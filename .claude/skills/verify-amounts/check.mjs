#!/usr/bin/env node
/**
 * verify-amounts：对 ledger/core.js 的金额精确性做穷举 + 生成的检查。
 *
 * 三条性质：
 *   P1 解析精确：parseAmountToCents 接受的每个输入，返回的「分」都等于按十进制字面量
 *      精确计算的值（BigInt 独立实现），拒绝的输入返回文档规定的错误码。
 *   P2 展示精确：formatCents 对每个整数分输出两位小数，且与独立实现的
 *      zh-CN 千分位格式完全一致。
 *   P3 累加精确：totalCents 的结果等于各笔有效金额的 BigInt 精确和。
 *
 * 用法：node .claude/skills/verify-amounts/check.mjs
 * 退出码 0 = 全部通过；1 = 有反例（打印输入与期望/实际）。
 */
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const skillDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(skillDir, '..', '..', '..');
const corePath = join(projectRoot, 'ledger', 'core.js');

const require = createRequire(import.meta.url);
const core = require(corePath);

const MAX_CENTS = BigInt(core.MAX_AMOUNT_CENTS); // 999999999999
const MAX_SAFE = 9007199254740991n;

let totalChecks = 0;
let failures = [];

function fail(property, detail) {
  failures.push({ property, detail });
  if (failures.length <= 20) {
    console.log('FAIL  [' + property + ']  ' + detail);
  }
}

// ---------------------------------------------------------------------------
// 独立 oracle：不复用 core.js 的正则与字符串拼接，用逐字符扫描 + BigInt。
// 语义来源：ledger/README.md「数据格式」与 parseAmountToCents 的 docstring。
// ---------------------------------------------------------------------------
function oracleParse(raw) {
  if (raw === null || raw === undefined) {
    return { ok: false, code: 'empty' };
  }
  const text = String(raw).trim();
  if (text === '') {
    return { ok: false, code: 'empty' };
  }

  let index = 0;
  let negative = false;
  const first = text[index];
  if (first === '+' || first === '-') {
    negative = first === '-';
    index += 1;
  }

  let whole = '';
  while (index < text.length && text[index] >= '0' && text[index] <= '9') {
    whole += text[index];
    index += 1;
  }

  let fraction = '';
  if (index < text.length && text[index] === '.') {
    index += 1;
    while (index < text.length && text[index] >= '0' && text[index] <= '9') {
      fraction += text[index];
      index += 1;
    }
    if (whole === '' && fraction === '') {
      return { ok: false, code: 'invalid' };
    }
  } else if (whole === '') {
    return { ok: false, code: 'invalid' };
  }

  if (index !== text.length) {
    return { ok: false, code: 'invalid' };
  }
  if (fraction.length > 2) {
    return { ok: false, code: 'too-many-decimals' };
  }

  const cents = BigInt(whole === '' ? '0' : whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  if (cents > MAX_SAFE) {
    return { ok: false, code: 'invalid' };
  }
  if (negative || cents <= 0n) {
    return { ok: false, code: 'not-positive' };
  }
  if (cents > MAX_CENTS) {
    return { ok: false, code: 'too-large' };
  }
  return { ok: true, cents: Number(cents) };
}

// zh-CN 千分位、两位小数；不含货币符号。
function oracleFormat(cents) {
  const value = BigInt(cents);
  const whole = (value / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = (value % 100n).toString().padStart(2, '0');
  return whole + '.' + fraction;
}

function sameParse(actual, expected) {
  if (actual.ok !== expected.ok) {
    return false;
  }
  return expected.ok ? actual.cents === expected.cents : actual.code === expected.code;
}

// ---------------------------------------------------------------------------
// 输入域
// ---------------------------------------------------------------------------
const FRAGMENTS = [''];
for (let digit = 0; digit <= 9; digit += 1) {
  FRAGMENTS.push('.' + digit);
}
for (let value = 0; value <= 99; value += 1) {
  FRAGMENTS.push('.' + String(value).padStart(2, '0'));
}

const LITERALS = [
  '', ' ', '\t', '\n', '0', '0.0', '0.00', '0.01', '0.001', '.5', '.50', '.', '1.',
  '+1.5', '+0', '-0', '-1', '-0.01', '1e3', 'Infinity', 'NaN', '0x10', '1,000', '1 000',
  '１２', '1.2.3', '..', '+', '-', ' 12.34 ', '\t12.34\n', '000000000000000001.23',
  '9999999999.99', '10000000000.00', '999999999999', '1000000000000',
  '9007199254740991', '9007199254740992', '9007199254740993', '99999999999999.99',
  null, undefined, 12.34, 0, -1, NaN, Infinity
];

function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function randomAmountText(random) {
  const wholeLength = 1 + Math.floor(random() * 12);
  let whole = String(1 + Math.floor(random() * 9));
  for (let index = 1; index < wholeLength; index += 1) {
    whole += String(Math.floor(random() * 10));
  }
  if (random() < 0.2) {
    whole = '0'.repeat(1 + Math.floor(random() * 3)) + whole;
  }
  const fractionLength = Math.floor(random() * 4); // 0..3 位小数
  let fraction = '';
  for (let index = 0; index < fractionLength; index += 1) {
    fraction += String(Math.floor(random() * 10));
  }
  let text = whole + (fractionLength > 0 ? '.' + fraction : '');
  const signRoll = random();
  if (signRoll < 0.08) {
    text = '-' + text;
  } else if (signRoll < 0.16) {
    text = '+' + text;
  }
  const side = Math.floor(random() * 5);
  if (side === 1) {
    text = ' ' + text;
  } else if (side === 2) {
    text = text + ' ';
  } else if (side === 3) {
    text = '  ' + text + '\t';
  }
  return text;
}

// ---------------------------------------------------------------------------
// P1 解析精确
// ---------------------------------------------------------------------------
function checkParse(text) {
  totalChecks += 1;
  const expected = oracleParse(text);
  let actual;
  try {
    actual = core.parseAmountToCents(text);
  } catch (error) {
    fail('P1', 'parseAmountToCents 抛异常：' + JSON.stringify(text) + ' -> ' + error.message);
    return false;
  }
  if (!sameParse(actual, expected)) {
    fail(
      'P1',
      'input=' + JSON.stringify(text) +
        ' expected=' + JSON.stringify(expected) +
        ' actual=' + JSON.stringify(actual)
    );
    return false;
  }
  return true;
}

function checkParseDomain() {
  let checked = 0;
  // 基础穷举：整数部 0..9999 × 0–2 位小数（含无小数、"." 形式）
  for (let whole = 0; whole <= 9999; whole += 1) {
    const base = String(whole);
    for (const fragment of FRAGMENTS) {
      checkParse(base + fragment);
      checked += 1;
    }
  }
  // 前导零：1–3 个前导 0
  for (let pad = 1; pad <= 3; pad += 1) {
    for (let whole = 0; whole <= 99; whole += 1) {
      const base = '0'.repeat(pad) + String(whole);
      for (const fragment of FRAGMENTS) {
        checkParse(base + fragment);
        checked += 1;
      }
    }
  }
  // 正负号
  for (const sign of ['+', '-']) {
    for (let whole = 0; whole <= 999; whole += 1) {
      for (const fragment of FRAGMENTS) {
        checkParse(sign + whole + fragment);
        checked += 1;
      }
    }
  }
  // 省略整数部的 ".5" 形式
  for (let value = 0; value <= 999; value += 1) {
    checkParse('.' + String(value).padStart(3, '0'));
    checked += 1;
  }
  // 字面量边界
  for (const literal of LITERALS) {
    checkParse(literal);
    checked += 1;
  }
  // 固定种子随机采样（覆盖 1–12 位整数、0–3 位小数、符号、空白）
  const random = mulberry32(0x5eed1234);
  for (let index = 0; index < 50000; index += 1) {
    checkParse(randomAmountText(random));
    checked += 1;
  }
  return checked;
}

// ---------------------------------------------------------------------------
// P2 展示精确
// ---------------------------------------------------------------------------
function checkFormat(cents) {
  totalChecks += 1;
  const expected = oracleFormat(cents);
  let actual;
  try {
    actual = core.formatCents(cents);
  } catch (error) {
    fail('P2', 'formatCents 抛异常：' + cents + ' -> ' + error.message);
    return false;
  }
  if (actual !== expected) {
    fail('P2', 'cents=' + cents + ' expected=' + JSON.stringify(expected) + ' actual=' + JSON.stringify(actual));
    return false;
  }
  return true;
}

function checkFormatDomain() {
  let checked = 0;
  for (let cents = 0; cents <= 200000; cents += 1) {
    checkFormat(cents);
    checked += 1;
  }
  const boundary = [
    Number(MAX_CENTS) - 1,
    Number(MAX_CENTS),
    1000000000,
    999999999,
    100000,
    99999
  ];
  for (const cents of boundary) {
    checkFormat(cents);
    checked += 1;
  }
  const random = mulberry32(0xf0f0f0f0);
  for (let index = 0; index < 5000; index += 1) {
    const cents = 1 + Math.floor(random() * Number(MAX_CENTS));
    checkFormat(cents);
    checked += 1;
  }
  return checked;
}

// ---------------------------------------------------------------------------
// P3 累加精确
// ---------------------------------------------------------------------------
function checkTotals() {
  let checked = 0;
  const random = mulberry32(0xabad1dea);
  for (let round = 0; round < 2000; round += 1) {
    totalChecks += 1;
    const count = 1 + Math.floor(random() * 50);
    const entries = [];
    let expected = 0n;
    for (let index = 0; index < count; index += 1) {
      const roll = random();
      if (roll < 0.1) {
        entries.push({ amount: 'nope' });
      } else if (roll < 0.2) {
        entries.push({ amount: -5 });
      } else if (roll < 0.3) {
        entries.push(null);
      } else {
        const cents = 1 + Math.floor(random() * 1000000000);
        entries.push({ amount: cents });
        expected += BigInt(cents);
      }
    }
    const actual = core.totalCents(entries);
    checked += 1;
    if (BigInt(actual) !== expected) {
      fail('P3', 'list=' + JSON.stringify(entries) + ' expected=' + expected + ' actual=' + actual);
    }
  }
  // 非数组输入
  for (const input of [null, undefined, 42, '123', {}]) {
    totalChecks += 1;
    checked += 1;
    if (core.totalCents(input) !== 0) {
      fail('P3', 'totalCents(' + JSON.stringify(input) + ') 应为 0，实际 ' + core.totalCents(input));
    }
  }
  return checked;
}

// ---------------------------------------------------------------------------
// 运行
// ---------------------------------------------------------------------------
console.log('CORE      ' + corePath);
console.log('P1 解析域  整数部 0–9999 × 0–2 位小数，含前导零、正负号、".5"、边界字面量与 5 万条固定种子随机输入');
console.log('P2 展示域  0–200000 分全量 + 边界值 + 5000 条随机大额');
console.log('P3 累加域  2000 组随机记录 + 非数组输入');
console.log('SCALE     MAX_AMOUNT_CENTS=' + core.MAX_AMOUNT_CENTS + '，MAX_SAFE_INTEGER=' + MAX_SAFE);

const beforeP1 = failures.length;
const p1 = checkParseDomain();
if (failures.length === beforeP1) {
  console.log('PASS  P1 解析精确（' + p1 + ' 个输入）');
}
const beforeP2 = failures.length;
const p2 = checkFormatDomain();
if (failures.length === beforeP2) {
  console.log('PASS  P2 展示精确（' + p2 + ' 个金额）');
}
const beforeP3 = failures.length;
const p3 = checkTotals();
if (failures.length === beforeP3) {
  console.log('PASS  P3 累加精确（' + p3 + ' 组输入）');
}

console.log('RESULT    ' + (failures.length === 0 ? 'PASS' : 'FAIL') + '  （' + totalChecks + ' 次检查，' + failures.length + ' 个反例）');
if (failures.length > 0) {
  process.exitCode = 1;
}
