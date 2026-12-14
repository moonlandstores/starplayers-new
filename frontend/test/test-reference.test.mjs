import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeTestReference} from '../src/testReference.mjs';
test('numeric test reference is namespaced and preserves leading zeros',()=>{assert.equal(makeTestReference('000000123456'),'TEST-000000123456');});
test('invalid references rejected',()=>{for(const v of ['', '123', '1234567890123', '12345678901x', 'TEST-123456789012', 123456789012])assert.equal(makeTestReference(v),null);});
