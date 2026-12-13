import { relative, sep } from 'node:path';

export class TestPage {
  /** @type {string} */
  static path = '/__duvay_sdk__/page.html';
  /** @type {string[]} */
  static skins = ['ios', 'material', 'macos', 'fluent', 'adwaita', 'web'];

  /**
   * @param {import('../tool/project-file.js').ProjectFile} project
   * @param {import('../tool/duvay-source.js').DuvaySource} duvay
   * @returns {string}
   */
  static html(project, duvay) {
    const source = `/${relative(project.folder, duvay.root).split(sep).join('/')}`;
    const entries = project.entries();
    return `<!doctype html>
<html lang="en" w-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DuVay SDK component test page</title>
<link rel="stylesheet" href="${source}/src/duvay.css">
${TestPage.skins.map((skin) => `<link rel="stylesheet" href="${source}/src/platforms/${skin}.css">`).join('\n')}
${entries.map((entry) => `<link rel="stylesheet" href="${TestPage.#file(entry, 'css')}">`).join('\n')}
<script src="${source}/src/duvay-directives.js"></script>
${entries.map((entry) => `<script type="module" src="${TestPage.#file(entry, 'js')}"></script>`).join('\n')}
<script type="module" src="${source}/sdk/core.js"></script>
<style>body { min-height: 100vh; } #root { padding: 1.5rem; }</style>
</head>
<body class="w-body">
<main id="root"></main>
</body>
</html>
`;
  }

  /**
   * @param {{ tag: string, folder: string }} entry
   * @param {string} extension
   * @returns {string}
   */
  static #file(entry, extension) {
    return `/${entry.folder.split(sep).join('/')}/${entry.tag}.${extension}`;
  }
}
