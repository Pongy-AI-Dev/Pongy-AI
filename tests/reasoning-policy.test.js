import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REASONING_FACTORS, REASONING_MODES, SPEED_MULTIPLIERS,
  normalizeReasoningMode, normalizeSpeedMultiplier,
  resolveAutoReasoning, resolveReasoningChoice
} from '../lib/reasoning-policy.js';

test('thinking modes expose the requested quota multipliers', () => {
  assert.deepEqual(REASONING_MODES, ['auto','low','medium','high','extra_high','ultra','max','persistent']);
  assert.deepEqual(
    ['low','medium','high','extra_high','ultra','max','persistent'].map(mode=>REASONING_FACTORS[mode]),
    [1,1.2,1.5,2,3,5,0.5]
  );
});

test('legacy saved levels migrate without losing the selected model', () => {
  assert.equal(normalizeReasoningMode('middle'), 'medium');
  assert.equal(normalizeReasoningMode('extra'), 'max');
  assert.equal(normalizeReasoningMode('deep'), 'high');
  assert.equal(normalizeReasoningMode('unknown'), 'auto');
});

test('speed multipliers are limited to the four supported settings', () => {
  assert.deepEqual(SPEED_MULTIPLIERS, [1,1.5,2,3]);
  assert.deepEqual([1,1.5,2,3,9,'fast',null].map(normalizeSpeedMultiplier), [1,1.5,2,3,1,1,1]);
});

test('Auto chooses bounded effort from current task complexity and inputs', () => {
  assert.equal(resolveAutoReasoning({text:'Hi'}), 'low');
  assert.equal(resolveAutoReasoning({text:'Compare these approaches and explain the tradeoffs, including performance, reliability, accessibility, maintainability, and the circumstances in which each option would be more suitable.'}), 'medium');
  assert.equal(resolveAutoReasoning({text:'Explain step by step why this works.'}), 'high');
  assert.equal(resolveAutoReasoning({profile:'coding',text:'Write a robust implementation.'}), 'extra_high');
  assert.equal(resolveAutoReasoning({profile:'coding',attachments:2,hasTools:true,text:'Audit this multi-file code project and migration.'}), 'ultra');
});

test('Max is only allowed on an active Plus model and entitlement', () => {
  assert.equal(resolveReasoningChoice({mode:'max',agent:'standard',plusActive:true}).code,'PLUS_REASONING_REQUIRED');
  assert.equal(resolveReasoningChoice({mode:'max',agent:'extra',plusActive:false}).code,'PLUS_REASONING_REQUIRED');
  const choice=resolveReasoningChoice({mode:'max',agent:'extra',plusActive:true});
  assert.equal(choice.ok,true);
  assert.equal(choice.level,'max');
  assert.equal(choice.quotaMultiplier,7.5);
});

test('Persistent requires the developer model and a real durable runner', () => {
  assert.equal(resolveReasoningChoice({mode:'persistent',agent:'standard',developer:true,persistentAvailable:true}).code,'DEVELOPER_REASONING_REQUIRED');
  assert.equal(resolveReasoningChoice({mode:'persistent',agent:'plasmon',developer:false,persistentAvailable:true}).code,'DEVELOPER_REASONING_REQUIRED');
  assert.equal(resolveReasoningChoice({mode:'persistent',agent:'plasmon',developer:true,persistentAvailable:false}).code,'PERSISTENT_RUNTIME_UNAVAILABLE');
  const choice=resolveReasoningChoice({mode:'persistent',agent:'plasmon',developer:true,persistentAvailable:true});
  assert.equal(choice.ok,true);
  assert.equal(choice.quotaMultiplier,0.05);
});

test('Plus and Dev quota multipliers are included, and speed never changes reasoning cost', () => {
  const plus=resolveReasoningChoice({mode:'high',agent:'extra',plusActive:true,speedMultiplier:3});
  const dev=resolveReasoningChoice({mode:'high',agent:'plasmon',developer:true,persistentAvailable:true,speedMultiplier:2});
  const normal=resolveReasoningChoice({mode:'high',agent:'standard',speedMultiplier:1});
  assert.equal(plus.quotaMultiplier,2.25);
  assert.equal(dev.quotaMultiplier,0.15);
  assert.equal(normal.quotaMultiplier,1.5);
  assert.equal(plus.reasoningFactor,normal.reasoningFactor);
});

test('global reasoning Off overrides the selected slider value safely', () => {
  const choice=resolveReasoningChoice({mode:'max',smart:false,agent:'standard',plusActive:false,speedMultiplier:2});
  assert.equal(choice.ok,true);
  assert.equal(choice.mode,'off');
  assert.equal(choice.level,'off');
  assert.equal(choice.speedMultiplier,2);
});
