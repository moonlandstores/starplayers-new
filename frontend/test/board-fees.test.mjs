import {test} from 'node:test';import assert from 'node:assert/strict';
import {demoPayout} from '../src/games/ludo/ludoEngine.js';
import {practicePot} from '../src/games/Saanp-Seedhi/practiceEconomy.js';
test('local board games use selected per-seat fee and preserve free mode',()=>{for(const count of [2,3,4]){for(const rate of [0,5,15,30]){const gross=100*count,fee=Math.round(gross*rate/100);assert.deepEqual(demoPayout(100,count,rate),{pot:gross,fee,prize:gross-fee});assert.deepEqual(practicePot(100,count,rate/100),{gross,fee,prize:gross-fee});assert.deepEqual(demoPayout(0,count,rate),{pot:0,fee:0,prize:0});assert.deepEqual(practicePot(0,count,rate/100),{gross:0,fee:0,prize:0});}}});
