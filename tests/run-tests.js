'use strict';
/* Offline fixture tests for the SteadFast Fraud Reporter engine.
 * No network, no real submissions — a fake Laravel form only. */
const fs = require('fs');
const path = require('path');
const E = require(path.join(__dirname, '..', 'engine.js'));

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name); }
}
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

const html = fs.readFileSync(path.join(__dirname, 'fixture.html'), 'utf8');

console.log('— Discovery —');
const forms = E.parseForms(html);
check('parses both forms', forms.length === 2);
const form = E.findFraudForm(forms);
check('finds the fraud form (not the decoy)', !!form && /\/user\/frauds$/.test(form.action));
check('form method is POST', form && form.method === 'POST');

console.log('— Field mapping —');
const map = E.mapFields(form);
check('phone mapped', !!map.phone && map.phone.name === 'phone');
check('name mapped', !!map.name && map.name.name === 'customer_name');
check('details mapped', !!map.details && map.details.name === 'details');
check('parcel mapped', !!map.parcel && map.parcel.name === 'parcel_id');

console.log('— Payload building —');
const data = {
  phone: '01712345678',
  name: 'Rahim Uddin',
  reasons: ['Blocked the number', 'Fake order'], // one numeric value, one text value
  details: 'Order kore phone off kore dise',
  parcelId: 'PCL-999'
};
const built = E.buildPayload(form, data, E.CREATE_URL);
const byName = {};
built.entries.forEach(([k, v]) => { (byName[k] = byName[k] || []).push(v); });
check('action resolved to absolute URL', built.action === 'https://steadfast.com.bd/user/frauds');
check('CSRF _token carried verbatim', eq(byName['_token'], ['TESTTOKEN123']));
check('phone in payload', eq(byName['phone'], ['01712345678']));
check('name in payload', eq(byName['customer_name'], ['Rahim Uddin']));
check('details in payload', eq(byName['details'], ['Order kore phone off kore dise']));
check('parcel in payload', eq(byName['parcel_id'], ['PCL-999']));
check('exactly the 2 chosen reasons sent', eq(byName['reasons[]'], ['3', 'Fake order']));
check('foundReasons correct', eq(built.foundReasons.slice().sort(), ['Blocked the number', 'Fake order'].sort()));
check('no missing reasons', built.missingReasons.length === 0);
check('no missing fields', built.missingFields.length === 0);

console.log('— Reason matching via labels/slugs —');
const built2 = E.buildPayload(form, { phone: '01812345678', name: 'Karim', reasons: ['Refused to take, no reason given'], details: '', parcelId: '' }, E.CREATE_URL);
const byName2 = {};
built2.entries.forEach(([k, v]) => { (byName2[k] = byName2[k] || []).push(v); });
check('slug value matched by label text', eq(byName2['reasons[]'], ['refused_to_take']));
check('3 reasons max honoured by payload (all 3 sent)', (() => {
  const b3 = E.buildPayload(form, { phone: '01912345678', name: 'Jamal', reasons: ['Fake order', 'Other', 'Not answering calls'], details: '', parcelId: '' }, E.CREATE_URL);
  return b3.entries.filter(([k]) => k === 'reasons[]').length === 3 && b3.missingReasons.length === 0;
})());
check('unknown reason reported missing', (() => {
  const b4 = E.buildPayload(form, { phone: '01912345678', name: 'Jamal', reasons: ['Fake order', 'Not a real reason'], details: '', parcelId: '' }, E.CREATE_URL);
  return eq(b4.missingReasons, ['Not a real reason']);
})());

console.log('— Validation —');
check('good data passes', E.validate(data).length === 0);
check('bad phone rejected (wrong prefix)', E.validate({ ...data, phone: '02712345678' }).length > 0);
check('bad phone rejected (too short)', E.validate({ ...data, phone: '0171234567' }).length > 0);
check('bad phone rejected (bad operator digit)', E.validate({ ...data, phone: '01212345678' }).length > 0);
check('empty name rejected', E.validate({ ...data, name: '  ' }).length > 0);
check('0 reasons rejected', E.validate({ ...data, reasons: [] }).length > 0);
check('>3 reasons rejected', E.validate({ ...data, reasons: ['Fake order', 'Other', 'Fake order', 'Other'] }).length > 0);
check('exactly 3 reasons passes', E.validate({ ...data, reasons: ['Fake order', 'Other', 'Not answering calls'] }).length === 0);

console.log('— Login detection —');
const loginHtml = '<html><form action="/login" method="POST"><input type="email" name="email"><input type="password" name="password"></form></html>';
check('login page detected', E.looksLikeLogin(loginHtml, 'https://steadfast.com.bd/login') === true);
check('fraud page not mistaken for login', E.looksLikeLogin(html, E.CREATE_URL) === false);

console.log('— Batch: phone normalisation —');
const B = require(path.join(__dirname, '..', 'batch.js'));
check('+880 number normalised', B.normalizePhone('+8801712345678') === '01712345678');
check('880 number normalised', B.normalizePhone('8801812345678') === '01812345678');
check('10-digit starting with 1 normalised', B.normalizePhone('1912345678') === '01912345678');
check('dashes/spaces cleaned', B.normalizePhone('01712-345 678') === '01712345678');
check('already-good number unchanged', B.normalizePhone('01712345678') === '01712345678');

console.log('— Batch: keyword -> reason mapping (Karon column) —');
check('"call dhore na" -> Not answering calls', eq(B.mapReasons('call dhore na'), ['Not answering calls']));
check('"block kore dise" -> Blocked the number', eq(B.mapReasons('block kore dise'), ['Blocked the number']));
check('"cancel kore dise" -> Cancelled after confirming', eq(B.mapReasons('cancel kore dise'), ['Cancelled after confirming']));
check('"fake order" -> Fake order', eq(B.mapReasons('fake order'), ['Fake order']));
check('"delivery charge dey nai" -> Refused delivery charge', eq(B.mapReasons('delivery charge dey nai'), ['Refused to give the delivery charge']));
check('"thikana vul chilo" -> Wrong address', eq(B.mapReasons('thikana vul chilo'), ['Wrong or incomplete address']));
check('"dam kom dite chay" -> Haggle', eq(B.mapReasons('dam kom dite chay'), ['Haggled or wanted to pay less']));
check('"use kore ferot dise" -> Used then returned', eq(B.mapReasons('product use kore ferot dise'), ['Used the product, then returned it']));
check('"kharap bebohar korse" -> Misbehaved', eq(B.mapReasons('kharap bebohar korse'), ['Misbehaved with the delivery man']));
check('"nite chay nai" -> Refused to take', eq(B.mapReasons('nite chay nai'), ['Refused to take, no reason given']));
check('exact canonical string passes through', eq(B.mapReasons('Fake order'), ['Fake order']));
check('two reasons in one cell', eq(B.mapReasons('fake, cancel'), ['Fake order', 'Cancelled after confirming']));

console.log('— Batch: reasons auto-selected from Ki korse text —');
check('REQUIRED example: 3 reasons in text order', eq(
  B.matchReasonsInText('call dhore na, confirm kore pore cancel kore dise, delivery charge o dite chay nai'),
  ['Not answering calls', 'Cancelled after confirming', 'Refused to give the delivery charge']));
check('details scan caps at 3', B.matchReasonsInText('fake, block, cancel, ferot').length === 3);
check('details scan no match -> empty', eq(B.matchReasonsInText('valo customer chilo'), []));

console.log('— Batch: CSV parse + row normalisation —');
const csvText =
  'Phone,Name,Ki korse,Karon\n' +
  '+8801712-345678,Rahim Uddin,Phone kore pai nai,\n' +
  '01812345678,,Order kore gayeb hoye geche,\n' +
  '01912345678,Jamal Hossain,Block kore dise,block\n';
const parsed = B.rowsFromAOA(B.parseCSV(csvText));
check('parses 3 rows, no file error', parsed.rows.length === 3 && parsed.error === '');
check('+880 row normalised to 01...', parsed.rows[0].phone === '01712345678' && parsed.rows[0].ok === true);
check('no-karon + no-keyword row -> 3 defaults', eq(parsed.rows[0].reasons,
  ['Other', 'Refused to take, no reason given', 'Not answering calls']));
check('missing-name row failed "Name nai"', parsed.rows[1].ok === false && parsed.rows[1].error === 'Name nai');
check('karon "block" row ok + mapped + padded to 3', parsed.rows[2].ok === true &&
  eq(parsed.rows[2].reasons, ['Blocked the number', 'Other', 'Refused to take, no reason given']));

console.log('— Batch: Karon priority over details scan —');
const prio = B.rowsFromAOA(B.parseCSV(
  'Phone,Name,Ki korse,Karon\n' +
  '01712345678,Test Man,call dhore na ar cancel kore dise,fake\n'));
check('explicit Karon wins over details (+ padded to 3)', prio.rows.length === 1 &&
  eq(prio.rows[0].reasons, ['Fake order', 'Other', 'Refused to take, no reason given']));
const autoRow = B.rowsFromAOA(B.parseCSV(
  'Phone,Name,Ki korse\n' +
  '01712345678,Auto Man,call dhore na pore cancel kore dise\n'));
check('no Karon column -> reasons from Ki korse (+ padded to 3)', autoRow.rows.length === 1 &&
  eq(autoRow.rows[0].reasons, ['Not answering calls', 'Cancelled after confirming', 'Other']));

console.log('— Batch: template + missing Phone column —');
const tpl = B.rowsFromAOA(B.parseCSV(B.TEMPLATE_CSV));
check('template parses to 2 valid rows', tpl.rows.length === 2 && tpl.rows.every(function (r) { return r.ok; }));
check('template row 1 reason from karon (+ padded to 3)', eq(tpl.rows[0].reasons,
  ['Not answering calls', 'Other', 'Refused to take, no reason given']));
check('template row 2 reason from karon (+ padded to 3)', eq(tpl.rows[1].reasons,
  ['Cancelled after confirming', 'Other', 'Refused to take, no reason given']));
const noPhone = B.rowsFromAOA([['Name', 'Ki korse'], ['Some Name', 'kichu korse']]);
check('missing Phone column -> clear error', !!noPhone.error && /Phone/.test(noPhone.error) && noPhone.rows.length === 0);

console.log('— Batch: payload building for 2 rows —');
const two = B.rowsFromAOA(B.parseCSV(
  'Phone,Name,Ki korse,Karon\n' +
  '01712345678,Rahim Uddin,Block kore dise,block\n' +
  '01812345678,Karim Sheikh,Fake order chilo,fake\n'));
check('both batch rows valid', two.rows.length === 2 && two.rows.every(function (r) { return r.ok; }));
two.rows.forEach(function (r, i) {
  const bp = E.buildPayload(form, { phone: r.phone, name: r.name, reasons: r.reasons, details: r.details, parcelId: '' }, E.CREATE_URL);
  const reasonsSent = bp.entries.filter(function ([k]) { return k === 'reasons[]'; }).map(function ([, v]) { return v; });
  const phoneSent = bp.entries.filter(function ([k]) { return k === 'phone'; }).map(function ([, v]) { return v; });
  check('batch row ' + (i + 1) + ' payload phone correct', eq(phoneSent, [r.phone]));
  check('batch row ' + (i + 1) + ' payload reasons use form values (3, padded, form order)',
    eq(reasonsSent, i === 0 ? ['3', 'refused_to_take', 'Other'] : ['refused_to_take', 'Fake order', 'Other']));
  check('batch row ' + (i + 1) + ' payload complete', bp.missingFields.length === 0 && bp.missingReasons.length === 0);
});

console.log('— Auto-pick: ALWAYS exactly 3 reasons —');
// (a) exactly 1 match -> padded to 3, defaults in fixed order
check('(a) 1 match from details -> 3 with padding order',
  eq(B.autoReasons('', 'block kore dise'),
    ['Blocked the number', 'Other', 'Refused to take, no reason given']));
check('(a) 1 match from Karon -> 3 with padding order',
  eq(B.autoReasons('fake', ''),
    ['Fake order', 'Other', 'Refused to take, no reason given']));
// (b) 0 matches -> the 3 defaults
check('(b) 0 matches -> 3 defaults',
  eq(B.autoReasons('', 'valo customer chilo'),
    ['Other', 'Refused to take, no reason given', 'Not answering calls']));
check('(b) empty everything -> 3 defaults',
  eq(B.autoReasons('', ''),
    ['Other', 'Refused to take, no reason given', 'Not answering calls']));
// (c) 2 matches incl. "Other" -> third is "Refused to take, no reason given"
check('(c) 2 matches incl Other -> third is Refused to take',
  eq(B.autoReasons('Other, fake', ''),
    ['Other', 'Fake order', 'Refused to take, no reason given']));
// (d) the exact-3-match example is unchanged (no padding added)
check('(d) exact 3 matches -> unchanged, no padding',
  eq(B.autoReasons('', 'call dhore na, confirm kore pore cancel kore dise, delivery charge o dite chay nai'),
    ['Not answering calls', 'Cancelled after confirming', 'Refused to give the delivery charge']));
// padToThree unit behaviour
check('padToThree([Other]) skips Other, takes next defaults',
  eq(B.padToThree(['Other']), ['Other', 'Refused to take, no reason given', 'Not answering calls']));
check('auto-pick result is always 3 distinct canonical reasons', (() => {
  var samples = ['', 'block', 'fake, cancel', 'kharap bebohar', 'Other'];
  return samples.every(function (s) {
    var r = B.autoReasons(s, s);
    return r.length === 3 && new Set(r).size === 3 &&
      r.every(function (x) { return B.CANONICAL.indexOf(x) !== -1; });
  });
})());
// (e) batch payload for a 1-match row carries exactly 3 reason values
const oneMatch = B.rowsFromAOA(B.parseCSV(
  'Phone,Name,Ki korse,Karon\n' +
  '01712345678,Payload Man,Block kore dise,\n'));
check('(e) 1-match batch row valid + has 3 reasons',
  oneMatch.rows.length === 1 && oneMatch.rows[0].ok === true && oneMatch.rows[0].reasons.length === 3);
const bpOne = E.buildPayload(form,
  { phone: oneMatch.rows[0].phone, name: oneMatch.rows[0].name, reasons: oneMatch.rows[0].reasons, details: oneMatch.rows[0].details, parcelId: '' },
  E.CREATE_URL);
const bpOneReasons = bpOne.entries.filter(function ([k]) { return k === 'reasons[]'; }).map(function ([, v]) { return v; });
check('(e) 1-match batch payload carries exactly 3 reason values',
  eq(bpOneReasons, ['3', 'refused_to_take', 'Other']) && bpOne.missingReasons.length === 0);

console.log('— Batch: headerless file (Phone, Name, Ki korse — no header row) —');
const BN_DETAILS = 'বিনীত অনুরোধ এই সব বিবেকহীন অমানুষ গুলোকে কখনো অগ্রিম ছাড়া পণ্য পাঠাবেন না। পণ্য রিটার্ন করলে কোনো ডেলিভারি চার্জ দিবে না।';
const BN_REASONS = ['Used the product, then returned it', 'Refused to give the delivery charge', 'Other'];
// (a) Sohol's exact file shape: 10-digit phones (leading 0 eaten by Excel),
//     name, same Bangla details text on every row, NO header row.
const headerless = B.rowsFromAOA(B.parseCSV(
  '1700000001,Test Ek,' + BN_DETAILS + '\n' +
  '1800000002,Test Dui,' + BN_DETAILS + '\n' +
  '1900000003,Test Tin,' + BN_DETAILS + '\n'));
check('(a) headerless parses 3 rows, no file error', headerless.rows.length === 3 && headerless.error === '');
check('(a) headerless phones normalised to 01...',
  eq(headerless.rows.map(function (r) { return r.phone; }),
    ['01700000001', '01800000002', '01900000003']));
check('(a) headerless rows all ok, sheet rows 1-3',
  headerless.rows.every(function (r) { return r.ok; }) &&
  eq(headerless.rows.map(function (r) { return r.row; }), [1, 2, 3]));
check('(a) Bangla details preserved', headerless.rows.every(function (r) { return r.details === BN_DETAILS; }));
check('(a) Bangla details -> return + delivery-charge + Other (exactly 3, text order)',
  headerless.rows.every(function (r) { return eq(r.reasons, BN_REASONS); }));
check('matchReasonsInText on the Bangla text finds 2 in order',
  eq(B.matchReasonsInText(BN_DETAILS),
    ['Used the product, then returned it', 'Refused to give the delivery charge']));
// (b) headerless with a 4th Karon column (Bangla keyword there)
const headerless4 = B.rowsFromAOA(B.parseCSV(
  '1700000001,Test Ek,details text,ব্লক করে দিছে\n'));
check('(b) headerless 4th Karon column honoured + padded to 3',
  headerless4.rows.length === 1 && headerless4.rows[0].ok === true &&
  eq(headerless4.rows[0].reasons, ['Blocked the number', 'Other', 'Refused to take, no reason given']));
// numeric phone cell (SheetJS gives a number when Excel stored it as one)
const numericCell = B.rowsFromAOA([[1900000003, 'Number Man', BN_DETAILS]]);
check('numeric phone cell handled (1900000003 -> 01900000003)',
  numericCell.rows.length === 1 && numericCell.rows[0].phone === '01900000003' && numericCell.rows[0].ok === true);
check('normalizePhone accepts a raw number', B.normalizePhone(1900000003) === '01900000003');
// (c) headered file still works, incl. Bangla details under headers
const headeredBn = B.rowsFromAOA(B.parseCSV(
  'Phone,Name,Ki korse\n' +
  '01700000001,Header Man,' + BN_DETAILS + '\n'));
check('(c) headered file with Bangla details still parses',
  headeredBn.rows.length === 1 && headeredBn.rows[0].ok === true &&
  headeredBn.rows[0].row === 2 && eq(headeredBn.rows[0].reasons, BN_REASONS));
// (d) neither headers nor data-like first row -> clear error
const neither = B.rowsFromAOA([['hello', 'world'], ['Some Name', 'kichu korse']]);
check('(d) no headers + no phone-like first cell -> clear Phone error',
  !!neither.error && /Phone/.test(neither.error) && neither.rows.length === 0);

console.log('— Batch: Bengali-script keywords —');
check('"কল ধরে না" -> Not answering calls', eq(B.mapReasons('কল ধরে না'), ['Not answering calls']));
check('"ব্লক করে দিছে" -> Blocked the number', eq(B.mapReasons('ব্লক করে দিছে'), ['Blocked the number']));
check('"অর্ডার বাতিল করেছে" -> Cancelled after confirming', eq(B.mapReasons('অর্ডার বাতিল করেছে'), ['Cancelled after confirming']));
check('"ভুয়া অর্ডার" -> Fake order', eq(B.mapReasons('ভুয়া অর্ডার'), ['Fake order']));
check('"দাম কম দিতে চায়" -> Haggle', eq(B.mapReasons('দাম কম দিতে চায়'), ['Haggled or wanted to pay less']));
check('"ডেলিভারি চার্জ দিবে না" -> Refused delivery charge', eq(B.mapReasons('ডেলিভারি চার্জ দিবে না'), ['Refused to give the delivery charge']));
check('"খারাপ ব্যবহার করেছে" -> Misbehaved', eq(B.mapReasons('খারাপ ব্যবহার করেছে'), ['Misbehaved with the delivery man']));
check('"ঠিকানা ভুল ছিল" -> Wrong address', eq(B.mapReasons('ঠিকানা ভুল ছিল'), ['Wrong or incomplete address']));
check('"পণ্য ফেরত দিয়েছে" -> Used then returned', eq(B.mapReasons('পণ্য ফেরত দিয়েছে'), ['Used the product, then returned it']));
check('"পার্সেল নেয় নাই" -> Refused to take', eq(B.mapReasons('পার্সেল নেয় নাই'), ['Refused to take, no reason given']));

console.log('— Batch: any text file (.txt/.tsv/pipe/semicolon/space) —');
// (a) .txt content in Sohol's exact shape: comma-separated, headerless,
//     10-digit phones, Bangla details — same result as the CSV case.
const txtA = B.rowsFromAOA(B.parseTextRows(
  '1700000001,Test Ek,' + BN_DETAILS + '\n' +
  '1800000002,Test Dui,' + BN_DETAILS + '\n' +
  '1900000003,Test Tin,' + BN_DETAILS + '\n'));
check('(a) .txt comma headerless -> 3 rows, no file error',
  txtA.rows.length === 3 && txtA.error === '');
check('(a) .txt phones normalised to 01...',
  eq(txtA.rows.map(function (r) { return r.phone; }),
    ['01700000001', '01800000002', '01900000003']));
check('(a) .txt Bangla details -> same 3 reasons as CSV case',
  txtA.rows.every(function (r) { return r.ok && eq(r.reasons, BN_REASONS); }));
// headered .txt still parses (headers recognised in text files too)
const txtH = B.rowsFromAOA(B.parseTextRows(
  'Phone,Name,Ki korse\n' +
  '1700000001,Test Ek,call dhore na\n'));
check('headered .txt still parses', txtH.rows.length === 1 &&
  txtH.rows[0].ok === true && txtH.rows[0].row === 2);
// (b) tab-separated headerless txt
const txtB = B.rowsFromAOA(B.parseTextRows(
  '1700000001\tTest Ek\tcall dhore na\n' +
  '1800000002\tTest Dui\tblock kore dise\n'));
check('(b) tab-separated headerless txt parses',
  txtB.rows.length === 2 && txtB.rows.every(function (r) { return r.ok; }));
check('(b) tab row reasons (matched + padded to 3)',
  eq(txtB.rows[0].reasons, ['Not answering calls', 'Other', 'Refused to take, no reason given']) &&
  eq(txtB.rows[1].reasons, ['Blocked the number', 'Other', 'Refused to take, no reason given']));
// (c) pipe-separated and semicolon-separated variants
const txtC1 = B.rowsFromAOA(B.parseTextRows('1700000001|Test Ek|fake order chilo\n'));
check('(c) pipe-separated row parses',
  txtC1.rows.length === 1 && txtC1.rows[0].ok === true &&
  txtC1.rows[0].phone === '01700000001' && txtC1.rows[0].reasons[0] === 'Fake order');
const txtC2 = B.rowsFromAOA(B.parseTextRows('1700000001;Test Ek;cancel kore dise\n'));
check('(c) semicolon-separated row parses',
  txtC2.rows.length === 1 && txtC2.rows[0].ok === true &&
  txtC2.rows[0].reasons[0] === 'Cancelled after confirming');
// (d) quoted CSV line: details contains a comma, preserved whole
const txtD = B.rowsFromAOA(B.parseTextRows(
  '1700000001,Test Ek,"call dhore na, pore block kore dise"\n'));
check('(d) quoted details with comma preserved whole',
  txtD.rows.length === 1 && txtD.rows[0].details === 'call dhore na, pore block kore dise');
check('(d) quoted details reasons from full text (exactly 3)',
  eq(txtD.rows[0].reasons, ['Not answering calls', 'Blocked the number', 'Other']));
// (e) space-separated line: phone, two-word name, details
const txtE = B.rowsFromAOA(B.parseTextRows('1700000001 Jowel Ahmed call dhore na\n'));
check('(e) space-separated phone normalised',
  txtE.rows.length === 1 && txtE.rows[0].phone === '01700000001' && txtE.rows[0].ok === true);
check('(e) space-separated name = "Jowel Ahmed"', txtE.rows[0].name === 'Jowel Ahmed');
check('(e) space-separated details kept',
  txtE.rows[0].details.indexOf('call dhore na') !== -1);
check('(e) space-separated reasons: Not answering first, exactly 3',
  txtE.rows[0].reasons.length === 3 && txtE.rows[0].reasons[0] === 'Not answering calls');
// space-separated with one-word name, then details keyword stops the name
const txtE2 = B.rowsFromAOA(B.parseTextRows('01700000001 Rahim block kore dise\n'));
check('space-separated one-word name stops before details keyword',
  txtE2.rows.length === 1 && txtE2.rows[0].name === 'Rahim' &&
  txtE2.rows[0].details.indexOf('block') !== -1 &&
  txtE2.rows[0].reasons[0] === 'Blocked the number');
// space-separated with Bangla details right after phone -> no name
const txtE3 = B.rowsFromAOA(B.parseTextRows('01700000001 কল ধরে না\n'));
check('space-separated Bangla details -> Name nai, reasons still picked',
  txtE3.rows.length === 1 && txtE3.rows[0].ok === false &&
  txtE3.rows[0].error === 'Name nai' &&
  txtE3.rows[0].reasons[0] === 'Not answering calls' &&
  txtE3.rows[0].reasons.length === 3);
// (f) content sniffing: signature decides, not the file name
check('(f) ZIP signature -> xlsx path',
  B.sniffFileKind(new Uint8Array([0x50, 0x4B, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00])) === 'xlsx');
check('(f) plain text bytes -> text path',
  B.sniffFileKind(new TextEncoder().encode('1700000001,Test Ek,call dhore na')) === 'text');
check('(f) renamed xlsx (signature only) still routes to SheetJS',
  B.sniffFileKind(new Uint8Array([0x50, 0x4B, 0x03, 0x04])) === 'xlsx');
check('(f) UTF-16LE BOM -> text, decoded correctly',
  B.sniffFileKind(new Uint8Array([0xFF, 0xFE, 0x31, 0x00, 0x37, 0x00])) === 'text' &&
  B.decodeText(new Uint8Array([0xFF, 0xFE, 0x31, 0x00, 0x37, 0x00])) === '17');
// (g) empty lines in a txt are skipped
const txtG = B.rowsFromAOA(B.parseTextRows(
  '\n\n1700000001,Test Ek,call dhore na\n\n\n1800000002,Test Dui,block kore dise\n\n'));
check('(g) empty lines skipped',
  txtG.rows.length === 2 && txtG.rows.every(function (r) { return r.ok; }));

console.log('— Preset "Ki korse" texts (8 selectable options) —');
const P = require(path.join(__dirname, '..', 'presets.js'));
check('8 presets, ids 1..8 in order',
  P.PRESETS.length === 8 &&
  eq(P.PRESETS.map(function (p) { return p.id; }), [1, 2, 3, 4, 5, 6, 7, 8]));
check('every preset has a short label + non-empty text',
  P.PRESETS.every(function (p) { return p.label && p.text && p.label.length < p.text.length; }));
check('preset #1 text verbatim', P.presetById(1).text ===
  'বিনীত অনুরোধ এই সব বিবেকহীন অমানুষ গুলোকে কখনো অগ্রিম ছাড়া পণ্য পাঠাবেন না। পণ্য রিটার্ন করলে কোনো ডেলিভারি চার্জ দিবে না।');
check('preset #3 text verbatim', P.presetById(3).text ===
  'SCAM ALERT এই লোকের কাছে প্রোডাক্ট পাঠালে নিশ্চিত ক্ষতিগ্রস্ত হবেন।প্রথমে খুব সুন্দরভাবে কথা বলে অর্ডার করবে।এরপর ডেলিভারি দেওয়ার সময় ডেলিভারি ম্যানকে বিভিন্ন ঠিকানায় ঘোরাবে,৩–৪ দিন ধরে বারবার ডেলিভারি ডেট পরিবর্তন করবে,সবশেষে মোবাইল নাম্বার ব্লক করে দেবে।আমাদের সাথে একইভাবে প্রতারণা করেছে।জানা গেছে, এই ব্যক্তি ৩টি আলাদা SIM ব্যবহার করে ব্যবসায়ীদের সাথে এভাবে প্রতারণা করে।সকল ব্যবসায়ীদের অনুরোধ:এই নাম্বার / ব্যক্তির সাথে কোনো ধরনের অর্ডার বা ডিল করবেন না।সতর্ক থাকুন, অন্যদেরও সতর্ক করুন। SCAMMER – BE AWARE');
check('presetById unknown id -> null', P.presetById(99) === null && P.presetById('custom') === null);
check('each preset auto-picks exactly 3 distinct canonical reasons',
  P.PRESETS.every(function (p) {
    var r = B.autoReasons('', p.text);
    return r.length === 3 && new Set(r).size === 3 &&
      r.every(function (x) { return B.CANONICAL.indexOf(x) !== -1; });
  }));
check('preset #1 reasons = return + delivery-charge + Other',
  eq(B.autoReasons('', P.presetById(1).text), BN_REASONS));
check('preset #2 Blocked first', B.autoReasons('', P.presetById(2).text)[0] === 'Blocked the number');
check('preset #4 has Not answering + Fake order', (() => {
  var r = B.autoReasons('', P.presetById(4).text);
  return r.indexOf('Not answering calls') !== -1 && r.indexOf('Fake order') !== -1;
})());
check('preset #5 has Not answering + Refused delivery charge', (() => {
  var r = B.autoReasons('', P.presetById(5).text);
  return r.indexOf('Not answering calls') !== -1 &&
    r.indexOf('Refused to give the delivery charge') !== -1;
})());

console.log('— New keywords (preset wording) —');
check('"ফোন বন্ধ রাখে" -> Not answering calls', eq(B.mapReasons('ফোন বন্ধ রাখে'), ['Not answering calls']));
check('"রিসিভ করে নাই" -> Refused to take', eq(B.mapReasons('রিসিভ করে নাই'), ['Refused to take, no reason given']));
check('"কেন্সেল করবে" -> Cancelled after confirming', eq(B.mapReasons('কেন্সেল করবে'), ['Cancelled after confirming']));
check('"বাটপার" -> Fake order', eq(B.mapReasons('বাটপার'), ['Fake order']));
check('"প্রতারক" -> Fake order', eq(B.mapReasons('প্রতারক'), ['Fake order']));
check('"চার্জও দেয়নি" -> Refused delivery charge', eq(B.mapReasons('চার্জও দেয়নি'), ['Refused to give the delivery charge']));
check('overlap: "কল রিসিভ করে না" = Not answering only (no Refused)',
  eq(B.matchReasonsInText('কল রিসিভ করে না'), ['Not answering calls']));
check('overlap: "পার্সেল রিসিভ করে না" = Refused to take',
  eq(B.matchReasonsInText('পার্সেল রিসিভ করে না'), ['Refused to take, no reason given']));

console.log('— Batch: preset fill / force override —');
const presetRows = B.rowsFromAOA(B.parseCSV(
  'Phone,Name,Ki korse,Karon\n' +
  '01700000001,Khali Details,,\n' +
  '01800000002,Nijer Details,call dhore na,\n' +
  '01900000003,Karon Ache,,fake\n')).rows;
check('preset fixture parses 3 rows', presetRows.length === 3);
const filled = B.applyPresetToRows(presetRows, P.presetById(1).text, false);
check('empty-details row gets preset text', filled[0].details === P.presetById(1).text);
check('empty-details row reasons auto-picked from preset (exactly 3)',
  eq(filled[0].reasons, BN_REASONS));
check('own-details row unchanged without force',
  filled[1].details === 'call dhore na' &&
  eq(filled[1].reasons, ['Not answering calls', 'Other', 'Refused to take, no reason given']));
check('empty details + explicit Karon: preset text filled, Karon reasons win',
  filled[2].details === P.presetById(1).text &&
  eq(filled[2].reasons, ['Fake order', 'Other', 'Refused to take, no reason given']));
check('applyPresetToRows does not mutate parsed rows',
  presetRows[0].details === '' && presetRows[1].details === 'call dhore na');
const forced = B.applyPresetToRows(presetRows, P.presetById(2).text, true);
check('force override replaces every row details with preset',
  forced.every(function (r) { return r.details === P.presetById(2).text; }));
check('force override reasons re-picked from preset (Blocked first)',
  forced[1].reasons[0] === 'Blocked the number' && forced[1].reasons.length === 3);
check('no preset text -> rows unchanged',
  eq(B.applyPresetToRows(presetRows, '', false).map(function (r) { return r.details; }),
    ['', 'call dhore na', '']));

console.log('— Batch: name-first lines (Naam age, phone pore) —');
// (a) dash lines, Latin + Bengali names -> name/phone, empty details
const nfA = B.rowsFromAOA(B.parseTextRows(
  'Test Ek - 01700000001\n' +
  'রহিম উদ্দিন - 01800000002\n'));
check('(a) name-first dash lines parse, no file error',
  nfA.rows.length === 2 && nfA.error === '');
check('(a) Latin name + phone correct, details empty',
  nfA.rows[0].ok === true && nfA.rows[0].name === 'Test Ek' &&
  nfA.rows[0].phone === '01700000001' && nfA.rows[0].details === '');
check('(a) Bengali name + phone correct, details empty',
  nfA.rows[1].ok === true && nfA.rows[1].name === 'রহিম উদ্দিন' &&
  nfA.rows[1].phone === '01800000002' && nfA.rows[1].details === '');
// (b) space lines: multi-word name, trailing-period name, +880 phone,
//     details after the phone kept
const nfB = B.rowsFromAOA(B.parseTextRows(
  'Test Dui Tin Char 01900000003\n' +
  'Test Panch Choy. 01600000004\n' +
  'Test Saat - +880 1500-000005 - call dhore na\n'));
check('(b) multi-word space name-first parses',
  nfB.rows[0].ok === true && nfB.rows[0].name === 'Test Dui Tin Char' &&
  nfB.rows[0].phone === '01900000003');
check('(b) trailing-period name cleaned',
  nfB.rows[1].ok === true && nfB.rows[1].name === 'Test Panch Choy' &&
  nfB.rows[1].phone === '01600000004');
check('(b) +880 spaced/dashed phone normalised, details after phone kept',
  nfB.rows[2].ok === true && nfB.rows[2].phone === '01500000005' &&
  nfB.rows[2].name === 'Test Saat' && nfB.rows[2].details === 'call dhore na' &&
  nfB.rows[2].reasons[0] === 'Not answering calls');
// phone with no name before it -> Name nai (never invented)
const nfNoName = B.rowsFromAOA(B.parseTextRows('Test Ek - 01700000001\n- 01800000002\n'));
check('name-first phone without name -> Name nai',
  nfNoName.rows.length === 2 && nfNoName.rows[1].ok === false &&
  nfNoName.rows[1].error === 'Name nai' && nfNoName.rows[1].phone === '01800000002');
// (c) mixed file: phone-first + name-first lines all parse
const nfC = B.rowsFromAOA(B.parseTextRows(
  '01700000001,Phone First,call dhore na\n' +
  'Name First - 01800000002\n' +
  '01900000003 Space First block kore dise\n' +
  'আরেক জন 01600000004\n'));
check('(c) mixed phone-first/name-first file: all 4 parse ok',
  nfC.rows.length === 4 && nfC.error === '' &&
  nfC.rows.every(function (r) { return r.ok; }));
check('(c) mixed rows keep their own name/phone',
  eq(nfC.rows.map(function (r) { return r.phone; }),
    ['01700000001', '01800000002', '01900000003', '01600000004']) &&
  nfC.rows[1].name === 'Name First' && nfC.rows[3].name === 'আরেক জন');
// (d) comma row name-first delimited (+ details after phone)
const nfD = B.rowsFromAOA(B.parseTextRows(
  'Rahim Test, 01700000001\n' +
  'Karim Test,01800000002,block kore dise\n'));
check('(d) comma name-first row parses',
  nfD.rows[0].ok === true && nfD.rows[0].name === 'Rahim Test' &&
  nfD.rows[0].phone === '01700000001' && nfD.rows[0].details === '');
check('(d) comma name-first with details cell kept',
  nfD.rows[1].ok === true && nfD.rows[1].details === 'block kore dise' &&
  nfD.rows[1].reasons[0] === 'Blocked the number');
// (e) duplicate phone in one file: first kept, later duplicate-skipped
const nfE = B.rowsFromAOA(B.parseTextRows(
  'Test Ek - 01700000001\n' +
  'Test Dui - 01800000002\n' +
  'Test Ek Abar - 01700000001\n'));
check('(e) first occurrence kept ok', nfE.rows[0].ok === true && nfE.rows[1].ok === true);
check('(e) duplicate marked duplicate-skipped, not submittable',
  nfE.rows[2].ok === false && nfE.rows[2].duplicate === true &&
  nfE.rows[2].error === 'Duplicate — bad dewa hoyeche');
check('(e) exactly 2 submittable rows',
  nfE.rows.filter(function (r) { return r.ok; }).length === 2);
// (f) one garbage line among good lines: batch not aborted
const nfF = B.rowsFromAOA(B.parseTextRows(
  'Test Ek - 01700000001\n' +
  'ei line e kono phone nai\n' +
  'Test Dui - 01800000002\n'));
check('(f) garbage line does not abort the file',
  nfF.error === '' && nfF.rows.length === 3);
check('(f) good rows around garbage still ok',
  nfF.rows[0].ok === true && nfF.rows[2].ok === true);
check('(f) garbage row error-marked "Phone pai nai"',
  nfF.rows[1].ok === false && nfF.rows[1].error === 'Phone pai nai');
// zero parseable lines -> the clear file error (not error rows)
const nfZero = B.rowsFromAOA(B.parseTextRows('hello world\naro ekta line\n'));
check('zero parseable lines -> clear Phone error, no rows',
  !!nfZero.error && /Phone/.test(nfZero.error) && nfZero.rows.length === 0);
// (g) Sohol's file shape end-to-end: name-first rows + force preset ->
//     payloads carry preset details + exactly 3 reasons
const nfG = B.rowsFromAOA(B.parseTextRows(
  'Test Ek - 01700000001\n' +
  'Test Dui 01800000002\n' +
  'টেস্ট তিন - 01900000003\n' +
  'Test Char Panch. 01600000004\n' +
  'Test Choy - 01500000005\n'));
check('(g) 5 name-first rows all ok, details empty',
  nfG.rows.length === 5 && nfG.rows.every(function (r) {
    return r.ok && r.details === '';
  }));
const nfGForced = B.applyPresetToRows(nfG.rows, P.presetById(1).text, true);
check('(g) force preset fills every row details + exactly 3 reasons',
  nfGForced.every(function (r) {
    return r.details === P.presetById(1).text && eq(r.reasons, BN_REASONS);
  }));
check('(g) payloads carry preset details + 3 reason values', nfGForced.every(function (r) {
  var bp = E.buildPayload(form,
    { phone: r.phone, name: r.name, reasons: r.reasons, details: r.details, parcelId: '' },
    E.CREATE_URL);
  var det = bp.entries.filter(function ([k]) { return k === 'details'; })
    .map(function ([, v]) { return v; });
  var rs = bp.entries.filter(function ([k]) { return k === 'reasons[]'; });
  return eq(det, [P.presetById(1).text]) && rs.length === 3 &&
    bp.missingFields.length === 0 && bp.missingReasons.length === 0;
}));


console.log('— Presets editable: seed / add / edit / delete / reset —');
{
  const seed = P.seedPresets();
  check('seedPresets returns the 8 built-ins verbatim',
    seed.length === 8 &&
    eq(seed.map(function (p) { return p.id; }), [1, 2, 3, 4, 5, 6, 7, 8]) &&
    seed[0].text === P.presetById(1).text &&
    seed[2].text === P.presetById(3).text &&
    seed[7].label === P.presetById(8).label);
  seed[0].text = 'mutated';
  check('seedPresets is a copy (seed data never mutated)',
    P.presetById(1).text !== 'mutated' && P.seedPresets()[0].text !== 'mutated');

  const added = P.addPreset(P.seedPresets(),
    '  9. Amar notun lekha  ',
    '  Call dhore na, number block kore dise  ', 'ptest1');
  check('addPreset appends trimmed, with the given id',
    added.length === 9 && added[8].id === 'ptest1' &&
    added[8].label === '9. Amar notun lekha' &&
    added[8].text === 'Call dhore na, number block kore dise');
  const addedAuto = P.addPreset(added, 'Aro ekta', 'Kichu ekta text');
  check('addPreset auto id is unique and not a seed id',
    addedAuto.length === 10 &&
    addedAuto[9].id !== 'ptest1' &&
    [1, 2, 3, 4, 5, 6, 7, 8].indexOf(addedAuto[9].id) === -1 &&
    P.findPreset(addedAuto, addedAuto[9].id).label === 'Aro ekta');
  check('addPreset does not mutate the input list', added.length === 9);

  const edited = P.updatePreset(added, 'ptest1',
    '9. Edit kora label', 'Phone bondho, parcel ney na');
  check('updatePreset changes label/text, keeps id + position',
    edited.length === 9 && edited[8].id === 'ptest1' &&
    edited[8].label === '9. Edit kora label' &&
    edited[8].text === 'Phone bondho, parcel ney na' &&
    edited[0].text === P.presetById(1).text);
  check('updatePreset unknown id leaves list unchanged',
    eq(P.updatePreset(added, 'nope', 'x', 'y').map(function (p) { return p.id; }),
       added.map(function (p) { return p.id; })));

  const deleted = P.deletePreset(added, 2);
  check('deletePreset removes by seed id',
    deleted.length === 8 && P.findPreset(deleted, 2) === null &&
    P.findPreset(deleted, 'ptest1') !== null);
  check('deletePreset removes by custom id / string seed id',
    P.deletePreset(added, 'ptest1').length === 8 &&
    P.deletePreset(P.seedPresets(), '3').length === 7);

  check('resetPresets restores the original 8',
    eq(P.resetPresets().map(function (p) { return p.id; }),
       [1, 2, 3, 4, 5, 6, 7, 8]) &&
    P.resetPresets()[0].text === P.presetById(1).text);

  check('validatePreset accepts normal label + text',
    P.validatePreset('Label', 'Kichu text').ok === true);
  check('validatePreset rejects empty/blank label and text',
    P.validatePreset('', 'text').ok === false &&
    P.validatePreset('   ', 'text').ok === false &&
    P.validatePreset('Label', '').ok === false &&
    P.validatePreset('Label', '  ').ok === false &&
    P.validatePreset(null, null).ok === false);
  check('validatePreset rejects overlong label (>60) and text (>2000)',
    P.validatePreset('x'.repeat(61), 'text').ok === false &&
    P.validatePreset('x'.repeat(60), 'text').ok === true &&
    P.validatePreset('Label', 'x'.repeat(2001)).ok === false &&
    P.validatePreset('Label', 'x'.repeat(2000)).ok === true);

  // selection fallback (dropdown behaviour after delete/edit)
  check('resolveSelection keeps existing + custom selections',
    P.resolveSelection(added, 'ptest1') === 'ptest1' &&
    P.resolveSelection(added, 3) === 3 &&
    P.resolveSelection(added, 'custom') === 'custom');
  check('resolveSelection: deleted id falls back to first preset',
    P.resolveSelection(P.deletePreset(P.seedPresets(), 1), 1) === 2);
  check('resolveSelection: empty list falls back to custom',
    P.resolveSelection([], 1) === 'custom' &&
    P.resolveSelection([], 'custom') === 'custom');

  // storage sanitising: absent -> null (seed), [] kept, junk filtered
  check('normalizePresets: absent/not-array -> null (caller seeds)',
    P.normalizePresets(undefined) === null &&
    P.normalizePresets(null) === null &&
    P.normalizePresets('junk') === null);
  check('normalizePresets: stored empty list stays empty (all deleted)',
    eq(P.normalizePresets([]), []));
  check('normalizePresets: valid entries kept trimmed, junk dropped',
    eq(P.normalizePresets([
      { id: 'px', label: '  L  ', text: '  T  ' },
      { id: '', label: 'L', text: 'T' },
      { label: 'L', text: 'T' },
      { id: 5, label: '', text: 'T' },
      'junk'
    ]), [{ id: 'px', label: 'L', text: 'T' }]));

  // custom/edited text still auto-picks exactly 3 reasons
  const customReasons = B.autoReasons('', added[8].text);
  check('custom preset text auto-picks exactly 3 reasons (matched first)',
    customReasons.length === 3 &&
    customReasons[0] === 'Not answering calls' &&
    customReasons.indexOf('Blocked the number') !== -1 &&
    customReasons.every(function (r) { return B.CANONICAL.indexOf(r) !== -1; }));
  const editedReasons = B.autoReasons('', edited[8].text);
  check('edited preset text auto-picks exactly 3 distinct reasons',
    editedReasons.length === 3 &&
    new Set(editedReasons).size === 3 &&
    editedReasons.every(function (r) { return B.CANONICAL.indexOf(r) !== -1; }));
}

console.log('— Background runner: manifest —');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
check('manifest declares background service worker',
  manifest.background && manifest.background.service_worker === 'background.js');
check('manifest version bumped to 1.4.0', manifest.version === '1.4.0');
check('permissions stay minimal (storage + tabs)',
  eq(manifest.permissions.slice().sort(), ['storage', 'tabs']));
check('host permission steadfast only',
  eq(manifest.host_permissions, ['https://steadfast.com.bd/*']));
check('background.js + runner.js exist',
  fs.existsSync(path.join(__dirname, '..', 'background.js')) &&
  fs.existsSync(path.join(__dirname, '..', 'runner.js')));

console.log('— Background runner: state machine + memory (mocks) —');
const RN = require(path.join(__dirname, '..', 'runner.js'));

function mockStorage(initial) {
  const data = JSON.parse(JSON.stringify(initial || {}));
  return {
    data,
    get: async (keys) => {
      const out = {};
      keys.forEach((k) => { if (k in data) out[k] = JSON.parse(JSON.stringify(data[k])); });
      return out;
    },
    set: async (obj) => {
      Object.keys(obj).forEach((k) => { data[k] = JSON.parse(JSON.stringify(obj[k])); });
    }
  };
}
function fakeRows(n, startAt) {
  const rows = [];
  for (let i = 0; i < n; i++) {
    rows.push({
      row: i + 1, phone: '017000000' + String((startAt || 1) + i).padStart(2, '0'),
      name: 'Test ' + ((startAt || 1) + i), details: 'call dhore na',
      reasons: ['Not answering calls', 'Other', 'Refused to take, no reason given'],
      ok: true, error: ''
    });
  }
  return rows;
}
function queueSubmit(results, calls) {
  let i = 0;
  return async (data) => {
    if (calls) calls.push(data.phone);
    const r = results[Math.min(i, results.length - 1)];
    i++;
    return typeof r === 'function' ? r(data) : r;
  };
}
const OK = { ok: true, message: 'Report submit hoyeche!' };
const FAIL = { ok: false, error: 'rejected', message: 'accept kore nai' };
function makeRunner(storage, submit, extra) {
  return RN.createRunner(Object.assign({
    storageGet: storage.get, storageSet: storage.set, submit,
    sleep: async () => {}, gapMs: 10, now: () => 1700000000000
  }, extra || {}));
}

(async () => {
  // createState transitions: ok -> pending, bad -> skipped
  const st0 = RN.createState([
    { row: 1, phone: '01700000001', name: 'A', ok: true },
    { row: 2, phone: '', name: 'B', ok: false, error: 'Phone pai nai' }
  ], 123);
  check('createState: running, ok row pending, bad row skipped',
    st0.status === 'running' && st0.startedAt === 123 &&
    st0.rows[0].status === 'pending' && st0.rows[1].status === 'skipped' &&
    st0.rows[1].note === 'Phone pai nai');
  check('counts + nextPendingIndex',
    RN.counts(st0).pending === 1 && RN.counts(st0).skipped === 1 &&
    RN.nextPendingIndex(st0) === 0);

  // happy path: runs to done in background, memory + lastResult written,
  // state persisted after every row, 4s-gap sleep between submissions
  {
    const storage = mockStorage();
    const calls = [];
    const sleeps = [];
    let stateDuringSecond = null;
    const submit = queueSubmit([OK, () => {
      stateDuringSecond = JSON.parse(JSON.stringify(storage.data.batchState));
      return OK;
    }, OK], calls);
    const runner = makeRunner(storage, submit, {
      sleep: async (ms) => { sleeps.push(ms); }
    });
    const started = await runner.start(fakeRows(3));
    check('start returns running immediately', started.ok === true && started.status === 'running');
    await runner.idle();
    const st = storage.data.batchState;
    check('batch runs to done, all rows ok',
      st.status === 'done' && st.rows.every((r) => r.status === 'ok') && !!st.finishedAt);
    check('summary counts ok/total', /3\/3 ta submit hoyeche, 0 ta fail/.test(st.summary));
    check('state persisted after every row (row1 ok before row2 submit)',
      stateDuringSecond && stateDuringSecond.rows[0].status === 'ok' &&
      stateDuringSecond.status === 'running');
    check('submitted memory has all 3 phones',
      eq(Object.keys(storage.data.submittedMemory).sort(),
        ['01700000001', '01700000002', '01700000003']));
    check('lastResult saved on done',
      storage.data.lastResult && storage.data.lastResult.ok === true);
    check('gap sleep between submissions (2 gaps for 3 rows)',
      sleeps.length === 2 && sleeps.every((ms) => ms === 10));
    check('default gap is 4000ms', RN.GAP_MS === 4000);
  }

  // new batch while running is blocked
  {
    const storage = mockStorage();
    let release;
    const gate = new Promise((res) => { release = res; });
    const runner = makeRunner(storage, async () => { await gate; return OK; });
    await runner.start(fakeRows(2));
    // let the loop reach the gated submit
    await new Promise((res) => setTimeout(res, 20));
    const second = await runner.start(fakeRows(2, 10));
    check('new batch while running blocked with clear message',
      second.ok === false && second.error === 'already_running' &&
      /already cholche/.test(second.message));
    release();
    await runner.idle();
    check('first batch still completes after blocked attempt',
      storage.data.batchState.status === 'done');
  }

  // STOP honoured after current row (during gap), persisted flag set
  {
    const storage = mockStorage();
    const calls = [];
    let runner;
    runner = makeRunner(storage, queueSubmit([OK, OK, OK], calls), {
      sleep: async () => { await runner.stop(); }
    });
    await runner.start(fakeRows(3));
    await runner.idle();
    const st = storage.data.batchState;
    check('STOP: batch stopped, only first row submitted',
      st.status === 'stopped' && calls.length === 1 &&
      st.rows[0].status === 'ok' && st.rows[1].status === 'pending');
    check('STOP flag persisted', storage.data.batchStopRequested === true);
  }

  // resume-from-storage picks next pending row (worker killed/restarted)
  {
    const seedState = RN.createState(fakeRows(3), 111);
    seedState.rows[0].status = 'ok';
    seedState.rows[0].note = 'submit hoyeche';
    const storage = mockStorage({
      batchState: seedState,
      submittedMemory: { '01700000001': 111 }
    });
    const calls = [];
    const runner = makeRunner(storage, queueSubmit([OK, OK], calls));
    const res = await runner.resumeIfNeeded();
    await runner.idle();
    check('resumeIfNeeded resumes running batch from next pending row',
      res.ok === true && eq(calls, ['01700000002', '01700000003']) &&
      storage.data.batchState.status === 'done');
  }

  // paused batch is NOT auto-resumed; manual resume completes it
  {
    const seedState = RN.createState(fakeRows(2), 111);
    seedState.status = 'paused';
    seedState.pauseReason = 'test pause';
    const storage = mockStorage({ batchState: seedState });
    const calls = [];
    const runner = makeRunner(storage, queueSubmit([OK, OK], calls));
    const auto = await runner.resumeIfNeeded();
    check('paused batch not auto-resumed on worker startup',
      auto.ok === false && calls.length === 0 &&
      storage.data.batchState.status === 'paused');
    const manual = await runner.resume({ manual: true });
    await runner.idle();
    check('manual Resume completes paused batch',
      manual.ok === true && calls.length === 2 &&
      storage.data.batchState.status === 'done');
  }

  // start while paused blocked; abandon frees it
  {
    const seedState = RN.createState(fakeRows(2), 111);
    seedState.status = 'paused';
    const storage = mockStorage({ batchState: seedState });
    const runner = makeRunner(storage, queueSubmit([OK, OK]));
    const blockedStart = await runner.start(fakeRows(1, 20));
    check('new batch while paused blocked (resume/abandon first)',
      blockedStart.ok === false && blockedStart.error === 'paused');
    await runner.abandon();
    check('abandon finalises paused batch as stopped',
      storage.data.batchState.status === 'stopped');
    const after = await runner.start(fakeRows(1, 20));
    await runner.idle();
    check('new batch allowed after abandon',
      after.ok === true && storage.data.batchState.status === 'done');
  }

  // login expiry pauses with row still pending; resume after login works
  {
    const storage = mockStorage();
    const calls = [];
    const runner = makeRunner(storage, queueSubmit([
      { ok: false, error: 'not_logged_in', message: 'login koro' }, OK, OK
    ], calls));
    await runner.start(fakeRows(2));
    await runner.idle();
    let st = storage.data.batchState;
    check('login expiry pauses, row stays pending, clear reason',
      st.status === 'paused' && st.rows[0].status === 'pending' &&
      /Login expire/.test(st.pauseReason));
    await runner.resume({ manual: true });
    await runner.idle();
    st = storage.data.batchState;
    check('resume after login completes batch',
      st.status === 'done' && st.rows.every((r) => r.status === 'ok'));
  }

  // form-discovery failure pauses with fallback state + pendingFill
  {
    const storage = mockStorage();
    const runner = makeRunner(storage, queueSubmit([
      { ok: false, error: 'no_form', message: 'form pai nai' }, OK
    ]));
    await runner.start(fakeRows(2));
    await runner.idle();
    let st = storage.data.batchState;
    check('no_form pauses with fallbackIndex + row skipped (no auto-retry)',
      st.status === 'paused' && st.fallbackIndex === 0 &&
      st.rows[0].status === 'skipped' && /auto-fill/.test(st.rows[0].note));
    check('pendingFill stashed for auto-fill tab',
      storage.data.pendingFill && storage.data.pendingFill.phone === '01700000001');
    await runner.resume({ manual: true });
    await runner.idle();
    st = storage.data.batchState;
    check('resume after fallback submits remaining rows only',
      st.status === 'done' && st.rows[1].status === 'ok' &&
      st.rows[0].status === 'skipped');
  }

  // 3 consecutive fails pause; manual resume gets a fresh chance
  {
    const storage = mockStorage();
    const runner = makeRunner(storage,
      queueSubmit([FAIL, FAIL, FAIL, OK, OK]));
    await runner.start(fakeRows(5));
    await runner.idle();
    let st = storage.data.batchState;
    check('3 consecutive fails pause the batch',
      st.status === 'paused' && RN.counts(st).fail === 3 &&
      RN.counts(st).pending === 2 && /Por por 3 ta fail/.test(st.pauseReason));
    await runner.resume({ manual: true });
    await runner.idle();
    st = storage.data.batchState;
    check('manual resume after 3-fail pause completes the rest',
      st.status === 'done' && RN.counts(st).ok === 2);
  }

  // submitted-memory filtering: preview marking + worker enforcement +
  // immediate memory write + clear wipes it
  {
    const memory = { '01700000001': 999 };
    const marked = RN.markSubmittedRows(fakeRows(2), memory);
    check('markSubmittedRows marks memory phone as skip with note',
      marked[0].ok === false && marked[0].alreadySubmitted === true &&
      marked[0].error === RN.ALREADY_NOTE && marked[1].ok === true);
    check('ALREADY note wording', RN.ALREADY_NOTE ===
      'Agei report kora hoyeche — bad dewa holo');

    const storage = mockStorage({ submittedMemory: memory });
    const calls = [];
    let memoryDuringSecond = null;
    const submit = queueSubmit([() => {
      memoryDuringSecond = JSON.parse(JSON.stringify(storage.data.submittedMemory));
      return OK;
    }], calls);
    const runner = makeRunner(storage, submit);
    // popup marking bypassed on purpose: worker must still enforce
    await runner.start(fakeRows(3));
    await runner.idle();
    const st = storage.data.batchState;
    check('worker skips memory phone, submits the rest',
      st.status === 'done' && st.rows[0].status === 'skipped' &&
      st.rows[0].alreadySubmitted === true &&
      eq(calls, ['01700000002', '01700000003']));
    check('success written to memory immediately (before next row)',
      memoryDuringSecond && !!memoryDuringSecond['01700000002']);

    await runner.clearMemory();
    check('clearMemory wipes submitted memory',
      eq(storage.data.submittedMemory, {}));
    const calls2 = [];
    const runner2 = makeRunner(storage, queueSubmit([OK], calls2));
    await runner2.start(fakeRows(1));
    await runner2.idle();
    check('after clear, previously-reported phone is submittable again',
      eq(calls2, ['01700000001']) &&
      storage.data.batchState.status === 'done');
  }

  // memory cap: oldest pruned past the limit
  {
    let mem = {};
    for (let i = 1; i <= 5; i++) {
      mem = RN.addToMemory(mem, '0170000000' + i, i * 1000, 3);
    }
    check('addToMemory caps at limit, keeps newest',
      eq(Object.keys(mem).sort(),
        ['01700000003', '01700000004', '01700000005']));
    check('default memory cap is 5000', RN.MEMORY_LIMIT === 5000);
  }

  // stop with no live loop (worker was killed) finalises stored batch;
  // resume then refuses to resurrect it
  {
    const seedState = RN.createState(fakeRows(2), 111);
    const storage = mockStorage({ batchState: seedState });
    const runner = makeRunner(storage, queueSubmit([OK, OK]));
    await runner.stop();
    check('STOP with dead worker finalises running batch as stopped',
      storage.data.batchState.status === 'stopped');
    const res = await runner.resumeIfNeeded();
    check('stopped batch is never auto-resumed',
      res.ok === false && storage.data.batchState.status === 'stopped');
  }

  console.log('\nTotal: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.log('  FAIL  async runner tests crashed: ' + (e && e.stack || e));
  console.log('\nTotal: ' + pass + ' passed, ' + (fail + 1) + ' failed');
  process.exit(1);
});
