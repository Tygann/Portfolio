import test from 'node:test';
import assert from 'node:assert/strict';
import {studioBuildLabel} from './build-identity.mjs';
test('only validated tags display a numbered build',()=>{assert.equal(studioBuildLabel({tag:'studio-build-61-c32df19'}),'Build 61 · c32df19');assert.equal(studioBuildLabel({tag:'studio-build-60'}),'Build 60');});
test('untagged deployments use validated creation timestamp',()=>{assert.equal(studioBuildLabel({timestamp:'2026-12-24T19:53:05.901Z'}),'Build 20261224.195305');assert.equal(studioBuildLabel({tag:'<script>',timestamp:'2026-12-24T19:53:05Z'}),'Build 20261224.195305');});
test('unavailable or malformed metadata never invents a number or inserts markup',()=>{for(const x of [null,{}, {tag:'studio-build-0'}, {tag:'studio-build-61-<script>'}, {timestamp:'2026-02-30T19:53:05Z'}, {timestamp:'invalid'}, {timestamp:'2026-12-24T19:53:05+01:00'}]) assert.equal(studioBuildLabel(x),'Build unavailable');});
