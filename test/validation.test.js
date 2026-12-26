import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePhonePayload } from '../src/validation.js';

test('accepts a local-format phone number and model', () => {
  const result = validatePhonePayload({ phone_number: '01712345678', phone_model: 'Pixel 9' });

  assert.deepEqual(result, {
    ok: true,
    value: { phoneNumber: '01712345678', phoneModel: 'Pixel 9' },
  });
});

test('stores every accepted spelling of a number in the 01XXXXXXXXX form', () => {
  const spellings = ['+8801712345678', '8801712345678', '008801712345678', '1712345678', ' +880 (17) 1234-5678 '];

  const stored = spellings.map((spelling) => validatePhonePayload({ phone_number: spelling, phone_model: 'X' }).value.phoneNumber);

  assert.deepEqual(stored, spellings.map(() => '01712345678'));
});

test('trims the phone model', () => {
  const result = validatePhonePayload({ phone_number: '01712345678', phone_model: ' Pixel 9 ' });

  assert.equal(result.value.phoneModel, 'Pixel 9');
});

test('rejects numbers that are not 11-digit 01XXXXXXXXX mobiles', () => {
  const invalid = ['0171234567', '017123456789', '02712345678', '+4477123456789', '+880171234567'];

  invalid.forEach((phoneNumber) => {
    assert.equal(validatePhonePayload({ phone_number: phoneNumber, phone_model: 'X' }).ok, false, phoneNumber);
  });
});

test('rejects a missing phone number', () => {
  const result = validatePhonePayload({ phone_model: 'Pixel 9' });

  assert.equal(result.ok, false);
  assert.match(result.error, /phone_number/);
});

test('rejects a phone number with letters', () => {
  const result = validatePhonePayload({ phone_number: '01712abc678', phone_model: 'Pixel 9' });

  assert.equal(result.ok, false);
});

test('rejects a phone number that is too short', () => {
  const result = validatePhonePayload({ phone_number: '12345', phone_model: 'Pixel 9' });

  assert.equal(result.ok, false);
});

test('rejects a missing or empty phone model', () => {
  assert.equal(validatePhonePayload({ phone_number: '01712345678' }).ok, false);
  assert.equal(validatePhonePayload({ phone_number: '01712345678', phone_model: '   ' }).ok, false);
});

test('rejects a phone model longer than 100 characters', () => {
  const result = validatePhonePayload({ phone_number: '01712345678', phone_model: 'x'.repeat(101) });

  assert.equal(result.ok, false);
});

test('rejects a body that is not an object', () => {
  assert.equal(validatePhonePayload(null).ok, false);
  assert.equal(validatePhonePayload('hello').ok, false);
  assert.equal(validatePhonePayload([]).ok, false);
});
