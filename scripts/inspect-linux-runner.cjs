'use strict';
const {PlatformAdapter}=require('../src/platform.cjs');
const {inspectListener}=require('../src/optimization/linux-identity.cjs');
inspectListener(new PlatformAdapter(),Number(process.argv[2])).then(
 row=>console.log(JSON.stringify(row,null,2)),
 error=>{console.error(error.message);process.exitCode=1;}
);
