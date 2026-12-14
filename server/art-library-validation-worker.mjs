import {parentPort,workerData} from 'node:worker_threads';
import {validate} from '../scripts/art-registry.mjs';

const {manifest,entries,base}=workerData;
const {errors}=validate(manifest,entries,base);
parentPort.postMessage({errors});
