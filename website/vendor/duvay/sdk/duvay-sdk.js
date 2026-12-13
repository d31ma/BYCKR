#!/usr/bin/env bun
import { DuvaySdkTool } from './tool/duvay-sdk-tool.js';

process.exitCode = await DuvaySdkTool.run(process.argv.slice(2), process.cwd());
