// Build BYCKR's iOS package (ADR 0026): byckr-ffi as a static library for the
// device and the simulator with the `mobile` profile, Byckr.xcframework with
// the CByckr module (crates/byckr-ffi/include), its release zip and SwiftPM
// checksum, inside a copy of the ByckrKit Swift package (<target>/byckr-ios/ByckrKit).
//
//   bun scripts/mobile/build-xcframework.mjs           # the xcframework and zip
//   bun scripts/mobile/build-xcframework.mjs --build-tests  # and compile the
//                                                           # tests, booting nothing
//   bun scripts/mobile/build-xcframework.mjs --test    # and XCTest on the
//                                                      # simulator (release job)
//
// Everything is written under <cargo target dir>/byckr-ios; a test run's
// Xcode derived data lives in a temporary folder and is deleted after it.
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CargoArtifacts } from '../cargo-artifacts.mjs'
import { DeviceGuard } from './device-guard.mjs'
import { IosSimulator } from './ios-simulator.mjs'
import { MobileTargets } from './mobile-targets.mjs'

class XcframeworkBuild {
    static PACKAGE = fileURLToPath(new URL('../../bindings/mobile/ios/ByckrKit/', import.meta.url))
    static HEADERS = fileURLToPath(new URL('../../crates/byckr-ffi/include/', import.meta.url))
    static TARGETS = [MobileTargets.IOS_DEVICE, MobileTargets.IOS_SIMULATOR]
    static LIBRARY = 'libbyckr_ffi.a'
    static PROFILE = 'mobile'
    static FRAMEWORK = 'Byckr.xcframework'

    static async run(options) {
        const output = CargoArtifacts.path('byckr-ios')
        for (const target of XcframeworkBuild.TARGETS) await XcframeworkBuild.buildLibrary(target)
        const copy = XcframeworkBuild.assemblePackage(output)
        const framework = join(copy, XcframeworkBuild.FRAMEWORK)
        await XcframeworkBuild.createFramework(framework)
        await XcframeworkBuild.zip(output, framework)
        if (options.includes('--build-tests')) await XcframeworkBuild.buildTests(copy)
        if (options.includes('--test')) await XcframeworkBuild.test(copy)
    }

    /** Compile ByckrKit and its tests for any simulator; no device starts. */
    static async buildTests(copy) {
        const derived = mkdtempSync(join(tmpdir(), 'fylo-xcbuild-'))
        try {
            await XcframeworkBuild.xcodebuild(
                copy,
                derived,
                'build-for-testing',
                'generic/platform=iOS Simulator'
            )
        } finally {
            rmSync(derived, { recursive: true, force: true })
        }
    }

    static buildLibrary(target) {
        return XcframeworkBuild.step(
            `cargo ${target}`,
            'cargo',
            [
                'build',
                '--locked',
                '--profile',
                XcframeworkBuild.PROFILE,
                '--target',
                target,
                '-p',
                'byckr-ffi'
            ],
            MobileTargets.environment(target, process.env)
        )
    }

    static createFramework(framework) {
        rmSync(framework, { recursive: true, force: true })
        const libraries = XcframeworkBuild.TARGETS.flatMap((target) => [
            '-library',
            CargoArtifacts.path(target, XcframeworkBuild.PROFILE, XcframeworkBuild.LIBRARY),
            '-headers',
            XcframeworkBuild.HEADERS
        ])
        return XcframeworkBuild.step('xcframework', 'xcodebuild', [
            '-create-xcframework',
            ...libraries,
            '-output',
            framework
        ])
    }

    static async zip(output, framework) {
        const zip = join(output, `byckr-ios-${XcframeworkBuild.version()}.xcframework.zip`)
        rmSync(zip, { force: true })
        await XcframeworkBuild.step('zip', 'ditto', [
            '-c',
            '-k',
            '--sequesterRsrc',
            '--keepParent',
            framework,
            zip
        ])
        // From the output folder: SwiftPM leaves a .build folder where it runs.
        const checksum = await XcframeworkBuild.capture(
            'swift',
            ['package', 'compute-checksum', zip],
            output
        )
        writeFileSync(`${zip}.checksum`, `${checksum.trim()}\n`)
        console.error(`=== xcframework ${zip} checksum ${checksum.trim()}`)
    }

    /**
     * A copy of the ByckrKit package beside the build output; the xcframework
     * is then written into it, so nothing large is copied.
     */
    static assemblePackage(output) {
        const copy = join(output, 'ByckrKit')
        rmSync(copy, { recursive: true, force: true })
        mkdirSync(copy, { recursive: true })
        for (const part of ['Package.swift', 'Sources', 'Tests']) {
            cpSync(join(XcframeworkBuild.PACKAGE, part), join(copy, part), { recursive: true })
        }
        return copy
    }

    /**
     * XCTest on the kept simulator, guarded from before its boot. Xcode's derived data goes to a temporary
     * folder on a local disk, deleted afterwards: Xcode renames its files in
     * place, which an NFS build volume refuses, and tests need no index.
     */
    static async test(copy) {
        const derived = mkdtempSync(join(tmpdir(), 'fylo-xctest-'))
        const simulator = new IosSimulator()
        await simulator.prepare()
        const guard = new DeviceGuard({ stop: () => simulator.stop() })
        guard.start()
        try {
            await simulator.start()
            await XcframeworkBuild.xcodebuild(
                copy,
                derived,
                'test',
                `platform=iOS Simulator,id=${simulator.udid}`
            )
        } finally {
            guard.end()
            await simulator.stop()
            rmSync(derived, { recursive: true, force: true })
        }
    }

    static xcodebuild(copy, derived, action, destination) {
        return XcframeworkBuild.step(
            `xcodebuild ${action}`,
            'xcodebuild',
            [
                action,
                '-scheme',
                'ByckrKit',
                '-destination',
                destination,
                '-derivedDataPath',
                derived,
                // The xcframework has no x86_64 simulator slice (ADR 0026).
                'ARCHS=arm64',
                'COMPILER_INDEX_STORE_ENABLE=NO'
            ],
            process.env,
            copy
        )
    }

    static version() {
        const manifest = readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
        return JSON.parse(manifest).version
    }

    static step(name, command, args, env = process.env, cwd = undefined) {
        console.error(`=== ${name}`)
        return new Promise((resolve, reject) => {
            const child = spawn(command, args, { stdio: 'inherit', env, cwd })
            child.once('error', reject)
            child.once('exit', (code) =>
                code === 0 ? resolve(undefined) : reject(new Error(`${name} exited with ${code}`))
            )
        })
    }

    static capture(command, args, cwd) {
        return new Promise((resolve, reject) => {
            const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'inherit'], cwd })
            let text = ''
            child.stdout.on('data', (chunk) => {
                text += chunk
            })
            child.once('error', reject)
            child.once('exit', (code) =>
                code === 0 ? resolve(text) : reject(new Error(`${command} exited with ${code}`))
            )
        })
    }
}

await XcframeworkBuild.run(process.argv.slice(2))
