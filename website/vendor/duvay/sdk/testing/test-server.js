import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { DuvaySource } from '../tool/duvay-source.js';
import { TestPage } from './test-page.js';

export class TestServer {
  /** @type {Record<string, string>} */
  static types = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
  };
  /** @type {string} */
  static host = '127.0.0.1';
  /** @type {number} */
  static ok = 200;
  /** @type {number} */
  static notFound = 404;

  /** @type {import('../tool/project-file.js').ProjectFile} */
  project;
  /** @type {DuvaySource} */
  duvay;
  /** @type {import('node:http').Server} */
  server;

  /** @param {import('../tool/project-file.js').ProjectFile} project */
  constructor(project) {
    this.project = project;
    this.duvay = new DuvaySource();
    this.server = createServer((request, response) => this.#answer(request, response));
  }

  /** @returns {Promise<void>} */
  listen() {
    return new Promise((done, fail) => {
      this.server.once('error', fail);
      this.server.listen(0, TestServer.host, done);
    });
  }

  /**
   * @param {string} path
   * @returns {string}
   */
  url(path) {
    return new URL(path, `http://${TestServer.host}:${this.server.address().port}`).href;
  }

  /** @returns {Promise<void>} */
  close() {
    return new Promise((done) => this.server.close(() => done()));
  }

  /**
   * @param {import('node:http').IncomingMessage} request
   * @param {import('node:http').ServerResponse} response
   * @returns {Promise<void>}
   */
  async #answer(request, response) {
    const path = decodeURIComponent(new URL(request.url, `http://${TestServer.host}`).pathname);
    const body = await this.#bodyFor(path).catch(() => null);
    TestServer.#send(response, path, body);
  }

  /**
   * @param {string} path
   * @returns {Promise<string | Buffer>}
   */
  async #bodyFor(path) {
    if (path === TestPage.path) return TestPage.html(this.project, this.duvay);
    return readFile(this.#safeFile(path));
  }

  /**
   * @param {string} path
   * @returns {string}
   */
  #safeFile(path) {
    const file = resolve(this.project.folder, `.${path}`);
    TestServer.#refuseOutside(relative(this.project.folder, file));
    return file;
  }

  /**
   * @param {string} path
   * @returns {void}
   */
  static #refuseOutside(path) {
    const hidden = path.split(sep).some((part) => part.startsWith('.'));
    if (hidden || isAbsolute(path)) throw new Error(`Refused: ${path}`);
  }

  /**
   * @param {import('node:http').ServerResponse} response
   * @param {string} path
   * @param {string | Buffer | null} body
   * @returns {void}
   */
  static #send(response, path, body) {
    const status = body === null ? TestServer.notFound : TestServer.ok;
    response.writeHead(status, { 'content-type': TestServer.#typeOf(path) });
    response.end(body ?? 'Not found');
  }

  /**
   * @param {string} path
   * @returns {string}
   */
  static #typeOf(path) {
    return TestServer.types[extname(path)] || 'application/octet-stream';
  }
}
