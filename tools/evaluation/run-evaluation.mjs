import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {main} from '../../b-independent-evaluation/pipeline/run-evaluation.mjs';
export {evaluateBundle} from '../../b-independent-evaluation/pipeline/run-evaluation.mjs';

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => {console.error(error.message);process.exitCode=1;});
}
