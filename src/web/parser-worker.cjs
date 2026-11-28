'use strict';
const {parentPort} = require('node:worker_threads');
const {extract} = require('./extract.cjs');
parentPort.once('message', input => {try {parentPort.postMessage({result: extract(input)});} catch (error) {parentPort.postMessage({error: error.message});}});
