import { PageStandIn } from './page-stand-in.js';

process.stdout.write(`\n${PageStandIn.marker}${JSON.stringify(await PageStandIn.load(process.argv.slice(2)))}\n`);
