import { CopyPlan } from './copy-plan.js';
import { DuvayCatalog } from './duvay-catalog.js';
import { ImportRule } from './import-rule.js';
import { RuntimeExports } from './runtime-exports.js';
import { SourceTransformer } from './source-transformer.js';

export class CopyTools {
  /** @type {import('./duvay-source.js').DuvaySource} */
  duvay;
  /** @type {DuvayCatalog} */
  catalog;
  /** @type {ImportRule} */
  rule;
  /** @type {SourceTransformer} */
  transformer;

  /** @param {import('./duvay-source.js').DuvaySource} duvay */
  constructor(duvay) {
    this.duvay = duvay;
    this.catalog = new DuvayCatalog(duvay);
    this.rule = new ImportRule(this.catalog, RuntimeExports.byName(duvay.entryPaths));
    this.transformer = new SourceTransformer(this.catalog, this.rule);
  }

  /**
   * @param {string[]} names
   * @returns {Array<{ file: string, tag: string, defines: string[], needs: string[], core: string[] }>}
   */
  plan(names) {
    return new CopyPlan(this.catalog, this.rule).add(names).list();
  }
}
