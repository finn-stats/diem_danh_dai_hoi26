/**
 * CONGRESS CHECK-IN - Google Apps Script
 * Spreadsheet tabs:
 *   Delegates       = master list read by the Netlify check-in app
 *   Form_Import_Log = duplicate / sync audit log
 *   Dashboard       = formula-driven summary
 *
 * Required Script Properties for the Netlify bridge:
 *   SPREADSHEET_ID, SHEET_NAME=Delegates, BRIDGE_KEY, STAFF_PIN
 *
 * Optional Google Form workflow:
 *   Link the Google Form response destination to this spreadsheet.
 *   Install the form-submit trigger from the CONGRESS CHECK-IN menu.
 *   Form questions should include full name and email. The script accepts
 *   common English and Vietnamese question headers (see FORM_HEADERS below).
 */

var QR_API_BASE = 'https://api.qrserver.com/v1/create-qr-code/';
var QR_IMAGE_SIZE = '220x220';
var MASTER_SHEET_NAME = 'Delegates';
var FORM_LOG_SHEET_NAME = 'Form_Import_Log';

var FORM_HEADERS = {
  full_name: ['Full Name', 'Name', 'Họ và tên', 'Họ tên', 'Tên đại biểu', 'Họ và tên đại biểu'],
  email: ['Email Address', 'Email', 'Địa chỉ email', 'Email liên hệ', 'Địa chỉ Email'],
  unit: ['Unit', 'Class', 'Đơn vị', 'Lớp', 'Đơn vị/Lớp', 'Chi đoàn/Lớp'],
  position: ['Position', 'Role', 'Chức vụ', 'Vai trò'],
  delegate_type: ['Delegate Type', 'Type', 'Tư cách', 'Tư cách đại biểu', 'Loại đại biểu'],
  timestamp: ['Timestamp', 'Dấu thời gian', 'Thời gian gửi', 'Thời điểm gửi'],
  gender: ['Gender', 'Giới tính'],
  ethnicity: ['Ethnicity', 'Dân tộc'],
  religion: ['Religion', 'Tôn giáo'],
  date_of_birth: ['Date of Birth', 'DOB', 'Ngày sinh', 'tháng, ngày, năm sinh']
};

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('CONGRESS CHECK-IN')
    .addItem('Generate missing IDs + QR tokens', 'generateMissingIdsAndQr')
    .addItem('Refresh QR images', 'refreshQrImages')
    .addSeparator()
    .addItem('Sync Google Form responses now', 'syncAllFormResponses')
    .addItem('Install Form submit trigger', 'installFormSubmitTrigger')
    .addSeparator()
    .addItem('Test master sheet connection', 'testSheetConnection')
    .addToUi();
}

// -----------------------------------------------------------------------------
// QR token and image generation
// -----------------------------------------------------------------------------

function generateMissingIdsAndQr() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(MASTER_SHEET_NAME);
  if (!sheet) throw new Error('Không tìm thấy tab ' + MASTER_SHEET_NAME);

  var values = sheet.getDataRange().getValues();
  if (values.length < 2) {
    SpreadsheetApp.getUi().alert('Chưa có đại biểu trong tab Delegates.');
    return;
  }

  var index = headerIndex_(values[0]);
  var required = ['delegate_id', 'full_name', 'email', 'unit', 'position', 'delegate_type', 'registration_source', 'registration_time', 'qr_token', 'qr_image_url', 'qr_code', 'check_in_status', 'check_in_time', 'checked_in_by', 'email_sent', 'email_sent_at'];
  var missing = required.filter(function (name) { return index[name] === undefined; });
  if (missing.length) throw new Error('Thiếu cột trong Delegates: ' + missing.join(', '));

  var usedTokens = {};
  var usedIds = {};
  var maxId = 0;
  values.slice(1).forEach(function (row) {
    var token = String(row[index.qr_token] || '').trim();
    if (token) usedTokens[token] = true;
    var id = String(row[index.delegate_id] || '').trim();
    if (id) {
      usedIds[id] = true;
      var match = id.match(/^DB(\d+)$/i);
      if (match) maxId = Math.max(maxId, Number(match[1]));
    }
  });

  var changed = 0;
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    var fullName = String(row[index.full_name] || '').trim();
    if (!fullName) continue;

    if (!String(row[index.delegate_id] || '').trim()) {
      var nextId;
      do { maxId++; nextId = 'DB' + String(maxId).padStart(3, '0'); } while (usedIds[nextId]);
      row[index.delegate_id] = nextId;
      usedIds[nextId] = true;
      changed++;
    }

    if (!String(row[index.qr_token] || '').trim()) {
      var newToken;
      do { newToken = Utilities.getUuid().replace(/-/g, '').substring(0, 20).toUpperCase(); } while (usedTokens[newToken]);
      row[index.qr_token] = newToken;
      usedTokens[newToken] = true;
      changed++;
    }

    if (!String(row[index.registration_source] || '').trim()) row[index.registration_source] = 'DIRECT';
    if (!row[index.registration_time]) row[index.registration_time] = new Date();
    if (!String(row[index.check_in_status] || '').trim()) row[index.check_in_status] = 'PENDING';
    if (row[index.email_sent] === '' || row[index.email_sent] === null) row[index.email_sent] = false;

    var qrUrl = buildQrUrl_(row[index.qr_token]);
    if (row[index.qr_image_url] !== qrUrl) row[index.qr_image_url] = qrUrl;
  }

  // Write back the master table in one operation.
  sheet.getRange(2, 1, values.length - 1, values[0].length).setValues(values.slice(1));
  writeQrImageFormulas_(sheet, index, values.length - 1);
  SpreadsheetApp.flush();
  SpreadsheetApp.getUi().alert('Đã kiểm tra ' + (values.length - 1) + ' dòng. Cấp mới/cập nhật ' + changed + ' trường ID hoặc QR.');
}

function refreshQrImages() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MASTER_SHEET_NAME);
  if (!sheet) throw new Error('Không tìm thấy tab ' + MASTER_SHEET_NAME);
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return;
  var index = headerIndex_(values[0]);
  ['qr_token', 'qr_image_url', 'qr_code'].forEach(function (name) {
    if (index[name] === undefined) throw new Error('Thiếu cột ' + name);
  });
  for (var i = 1; i < values.length; i++) {
    var token = String(values[i][index.qr_token] || '').trim();
    if (token) sheet.getRange(i + 1, index.qr_image_url + 1).setValue(buildQrUrl_(token));
  }
  writeQrImageFormulas_(sheet, index, values.length - 1);
  SpreadsheetApp.flush();
  SpreadsheetApp.getUi().alert('Đã làm mới đường dẫn và ảnh QR cho các đại biểu có qr_token.');
}

function writeQrImageFormulas_(sheet, index, rowCount) {
  if (rowCount <= 0) return;
  var qrCol = index.qr_code + 1;
  var urlColLetter = columnToLetter_(index.qr_image_url + 1);
  var tokenColLetter = columnToLetter_(index.qr_token + 1);
  var formulas = [];
  for (var r = 2; r <= rowCount + 1; r++) {
    formulas.push(['=IF(' + tokenColLetter + r + '="","",IMAGE(' + urlColLetter + r + ',4,110,110))']);
  }
  sheet.getRange(2, qrCol, rowCount, 1).setFormulas(formulas);
  sheet.setColumnWidth(qrCol, 125);
  sheet.setRowHeights(2, rowCount, 115);
}

function buildQrUrl_(token) {
  return QR_API_BASE + '?size=' + QR_IMAGE_SIZE + '&data=' + encodeURIComponent(String(token));
}

function makeQrToken_(usedTokens) {
  var token;
  do { token = Utilities.getUuid().replace(/-/g, '').substring(0, 20).toUpperCase(); } while (usedTokens[token]);
  usedTokens[token] = true;
  return token;
}

// -----------------------------------------------------------------------------
// Google Form response import
// -----------------------------------------------------------------------------

function installFormSubmitTrigger() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var exists = ScriptApp.getProjectTriggers().some(function (trigger) {
    return trigger.getHandlerFunction() === 'handleFormSubmit';
  });
  if (!exists) {
    ScriptApp.newTrigger('handleFormSubmit').forSpreadsheet(ss).onFormSubmit().create();
  }
  SpreadsheetApp.getUi().alert(exists ? 'Trigger đã được cài trước đó.' : 'Đã cài trigger. Phản hồi Google Form mới sẽ được đồng bộ vào Delegates.');
}

function handleFormSubmit(e) {
  if (!e || !e.range) return;
  var sourceSheet = e.range.getSheet();
  if (sourceSheet.getName() === MASTER_SHEET_NAME || sourceSheet.getName() === FORM_LOG_SHEET_NAME) return;
  importFormResponseRow_(sourceSheet, e.range.getRow());
}

function syncAllFormResponses() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var reserved = ['Delegates', 'Dashboard', 'Event_Settings', 'Form_Import_Log', 'START_HERE'];
  var totalImported = 0;
  var reviewed = 0;
  ss.getSheets().forEach(function (sheet) {
    if (reserved.indexOf(sheet.getName()) !== -1) return;
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return;
    var firstRow = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    var detectedHeaders = mapFormHeaders_(firstRow);
    if (detectedHeaders.full_name < 0 && detectedHeaders.email < 0) return;
    for (var r = 2; r <= lastRow; r++) {
      var result = importFormResponseRow_(sheet, r);
      if (result === 'IMPORTED') totalImported++;
      if (result === 'NEEDS_REVIEW' || result === 'DUPLICATE_EMAIL') reviewed++;
    }
  });
  SpreadsheetApp.getUi().alert('Đồng bộ hoàn tất. Đã thêm: ' + totalImported + '. Cần rà soát: ' + reviewed + '. Xem tab Form_Import_Log.');
}

function importFormResponseRow_(sourceSheet, sourceRow) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var logSheet = getOrCreateFormLog_(ss);
  var logValues = logSheet.getDataRange().getValues();
  var existingKeys = {};
  for (var i = 1; i < logValues.length; i++) {
    existingKeys[String(logValues[i][0]) + '|' + String(logValues[i][2])] = true;
  }
  var key = String(sourceSheet.getSheetId()) + '|' + sourceRow;
  if (existingKeys[key]) return 'ALREADY_PROCESSED';

  var data = sourceSheet.getDataRange().getValues();
  if (sourceRow < 2 || sourceRow > data.length) return 'SKIPPED';
  var headerMap = mapFormHeaders_(data[0]);
  if (headerMap.full_name < 0 && headerMap.email < 0) return 'NOT_FORM_SHEET';
  var row = data[sourceRow - 1];
  var fullName = valueAt_(row, headerMap.full_name);
  var email = valueAt_(row, headerMap.email).toLowerCase();
  var unit = valueAt_(row, headerMap.unit);
  var position = valueAt_(row, headerMap.position);
  var delegateType = valueAt_(row, headerMap.delegate_type) || 'Đại biểu chính thức';
  var timestamp = valueAt_(row, headerMap.timestamp);
  var gender = valueAt_(row, headerMap.gender);
  var ethnicity = valueAt_(row, headerMap.ethnicity);
  var religion = valueAt_(row, headerMap.religion);
  var dateOfBirth = valueAt_(row, headerMap.date_of_birth);

  if (!fullName || !email) {
    appendFormLog_(logSheet, sourceSheet.getSheetId(), sourceSheet.getName(), sourceRow, email, 'NEEDS_REVIEW', '', 'Thiếu họ tên hoặc email. Kiểm tra tiêu đề cột Google Form và phản hồi.');
    return 'NEEDS_REVIEW';
  }

  var master = ss.getSheetByName(MASTER_SHEET_NAME);
  if (!master) throw new Error('Không tìm thấy tab ' + MASTER_SHEET_NAME);
  var masterValues = master.getDataRange().getValues();
  var masterIndex = headerIndex_(masterValues[0] || []);
  var duplicatePersonId = '';
  var sharedEmailIds = [];
  var normalizedFullName = normalizeHeader_(fullName);
  for (var j = 1; j < masterValues.length; j++) {
    var existingEmail = String(masterValues[j][masterIndex.email] || '').trim().toLowerCase();
    if (existingEmail && existingEmail === email) {
      var existingName = normalizeHeader_(masterValues[j][masterIndex.full_name] || '');
      var existingId = String(masterValues[j][masterIndex.delegate_id] || '');
      if (existingName && existingName === normalizedFullName) {
        duplicatePersonId = existingId;
        break;
      }
      if (existingId) sharedEmailIds.push(existingId);
    }
  }
  if (duplicatePersonId) {
    appendFormLog_(logSheet, sourceSheet.getSheetId(), sourceSheet.getName(), sourceRow, email, 'DUPLICATE_EMAIL', duplicatePersonId, 'Email và họ tên đã có trong Delegates. BTC kiểm tra phản hồi trùng.');
    return 'DUPLICATE_EMAIL';
  }

  var usedTokens = {};
  var maxId = 0;
  for (var k = 1; k < masterValues.length; k++) {
    var t = String(masterValues[k][masterIndex.qr_token] || '').trim();
    if (t) usedTokens[t] = true;
    var id = String(masterValues[k][masterIndex.delegate_id] || '').trim();
    var m = id.match(/^DB(\d+)$/i);
    if (m) maxId = Math.max(maxId, Number(m[1]));
  }
  var newId;
  do { maxId++; newId = 'DB' + String(maxId).padStart(3, '0'); }
  while (masterValues.slice(1).some(function (r) { return String(r[masterIndex.delegate_id] || '') === newId; }));
  var token = makeQrToken_(usedTokens);
  var headers = masterValues[0];
  var newRow = new Array(headers.length).fill('');
  setByHeader_(newRow, masterIndex, 'delegate_id', newId);
  setByHeader_(newRow, masterIndex, 'full_name', fullName);
  setByHeader_(newRow, masterIndex, 'email', email);
  setByHeader_(newRow, masterIndex, 'unit', unit);
  setByHeader_(newRow, masterIndex, 'position', position);
  setByHeader_(newRow, masterIndex, 'delegate_type', delegateType);
  setByHeader_(newRow, masterIndex, 'registration_source', 'GOOGLE_FORM');
  setByHeader_(newRow, masterIndex, 'registration_time', timestamp || new Date());
  setByHeader_(newRow, masterIndex, 'qr_token', token);
  setByHeader_(newRow, masterIndex, 'qr_image_url', buildQrUrl_(token));
  setByHeader_(newRow, masterIndex, 'check_in_status', 'PENDING');
  setByHeader_(newRow, masterIndex, 'email_sent', false);
  setByHeader_(newRow, masterIndex, 'gender', gender);
  setByHeader_(newRow, masterIndex, 'ethnicity', ethnicity);
  setByHeader_(newRow, masterIndex, 'religion', religion);
  setByHeader_(newRow, masterIndex, 'date_of_birth', dateOfBirth);
  if (sharedEmailIds.length) {
    setByHeader_(newRow, masterIndex, 'notes', 'Email này cũng được dùng cho đại biểu: ' + sharedEmailIds.join(', ') + '. BTC kiểm tra người nhận email.');
  }
  master.appendRow(newRow);
  var newMasterRow = master.getLastRow();
  var qrCodeCol = masterIndex.qr_code;
  var qrUrlCol = masterIndex.qr_image_url;
  if (qrCodeCol !== undefined && qrUrlCol !== undefined) {
    master.getRange(newMasterRow, qrCodeCol + 1).setFormula('=IMAGE(' + columnToLetter_(qrUrlCol + 1) + newMasterRow + ',4,110,110)');
    master.setRowHeight(newMasterRow, 115);
  }

  appendFormLog_(logSheet, sourceSheet.getSheetId(), sourceSheet.getName(), sourceRow, email, 'IMPORTED', newId, sharedEmailIds.length ? 'Đã thêm và tạo QR. Email dùng chung với ID: ' + sharedEmailIds.join(', ') + '. BTC kiểm tra người nhận.' : 'Đã thêm vào Delegates. QR token đã được tạo.');
  return 'IMPORTED';
}

function mapFormHeaders_(headers) {
  var normalized = headers.map(normalizeHeader_);
  var result = {};
  Object.keys(FORM_HEADERS).forEach(function (key) {
    var aliases = FORM_HEADERS[key].map(normalizeHeader_);
    result[key] = normalized.findIndex(function (h) { return aliases.indexOf(h) !== -1; });
  });
  return result;
}

function valueAt_(row, index) {
  if (index === undefined || index < 0) return '';
  var value = row[index];
  return value instanceof Date ? value : String(value == null ? '' : value).trim();
}

function normalizeHeader_(value) {
  return String(value || '').trim().toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function setByHeader_(row, index, name, value) {
  if (index[name] !== undefined) row[index[name]] = value;
}

function getOrCreateFormLog_(ss) {
  var sheet = ss.getSheetByName(FORM_LOG_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(FORM_LOG_SHEET_NAME);
    sheet.appendRow(['source_sheet_id', 'source_sheet', 'source_row', 'email', 'sync_status', 'delegate_id', 'synced_at', 'note']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function appendFormLog_(sheet, sourceSheetId, sourceName, sourceRow, email, status, delegateId, note) {
  sheet.appendRow([sourceSheetId, sourceName, sourceRow, email, status, delegateId, new Date(), note]);
}

// -----------------------------------------------------------------------------
// Netlify <-> Apps Script check-in API (kept compatible with the existing app)
// -----------------------------------------------------------------------------

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var props = PropertiesService.getScriptProperties();
    var expectedBridgeKey = props.getProperty('BRIDGE_KEY');
    if (!expectedBridgeKey || !safeEquals_(String(body.bridge_key || ''), expectedBridgeKey)) {
      return json_({ ok: false, message: 'Unauthorized bridge.' });
    }

    var expectedPin = props.getProperty('STAFF_PIN');
    if (!expectedPin || !safeEquals_(String(body.staff_pin || ''), expectedPin)) {
      return json_({ ok: false, message: 'Mã nhân viên không chính xác hoặc chưa được cấu hình.' });
    }

    var action = String(body.action || '');
    if (action === 'init') return json_(initData_());
    if (action === 'checkin') return json_(checkIn_(body));
    return json_({ ok: false, message: 'Action không được hỗ trợ.' });
  } catch (err) {
    return json_({ ok: false, message: err && err.message ? err.message : String(err) });
  }
}

function initData_() {
  var table = readDelegates_();
  var delegates = table.rows.map(function (row) { return toPublicDelegate_(row, table.index); });
  var checked = delegates.filter(function (d) { return d.check_in_status === 'CHECKED_IN'; }).length;
  return {
    ok: true,
    summary: { total: delegates.length, checked_in: checked, pending: delegates.length - checked },
    delegates: delegates
  };
}

function checkIn_(body) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var table = readDelegates_();
    var idx = table.index;
    var token = String(body.qr_token || '').trim();
    if (!token) return { ok: false, message: 'Thiếu qr_token.' };

    var foundRow = -1;
    for (var i = 0; i < table.rows.length; i++) {
      var rowToken = String(table.rows[i][idx.qr_token] || '').trim();
      var rowId = String(table.rows[i][idx.delegate_id] || '').trim();
      if ((rowToken && safeEquals_(rowToken, token)) || (rowId && safeEquals_(rowId, token))) { foundRow = i; break; }
    }
    if (foundRow < 0) return { ok: false, message: 'QR token không tồn tại trong danh sách đại biểu.' };

    var sheetRow = foundRow + 2;
    var row = table.rows[foundRow];
    var currentStatus = String(row[idx.check_in_status] || '').trim().toUpperCase();
    var current = toPublicDelegate_(row, idx);
    if (currentStatus === 'CHECKED_IN') {
      return { ok: true, status: 'ALREADY_CHECKED_IN', delegate: current };
    }

    var now = new Date();
    var timeText = Utilities.formatDate(now, Session.getScriptTimeZone(), 'HH:mm:ss');
    table.sheet.getRange(sheetRow, idx.check_in_status + 1).setValue('CHECKED_IN');
    table.sheet.getRange(sheetRow, idx.check_in_time + 1).setValue(timeText);
    table.sheet.getRange(sheetRow, idx.checked_in_by + 1).setValue(String(body.operator_name || 'Ban To Chuc'));

    current.check_in_status = 'CHECKED_IN';
    current.check_in_time = timeText;
    current.checked_in_by = String(body.operator_name || 'Ban To Chuc');
    return { ok: true, status: 'CHECKED_IN', delegate: current };
  } finally {
    lock.releaseLock();
  }
}

function readDelegates_() {
  var props = PropertiesService.getScriptProperties();
  var spreadsheetId = props.getProperty('SPREADSHEET_ID');
  var sheetName = props.getProperty('SHEET_NAME') || MASTER_SHEET_NAME;
  if (!spreadsheetId) throw new Error('Chưa cấu hình SPREADSHEET_ID trong Script Properties.');
  var ss = SpreadsheetApp.openById(spreadsheetId);
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('Không tìm thấy sheet: ' + sheetName);
  var values = sheet.getDataRange().getDisplayValues();
  if (values.length < 2) return { sheet: sheet, index: headerIndex_(values[0] || []), rows: [] };

  var index = headerIndex_(values[0]);
  var required = ['delegate_id', 'full_name', 'unit', 'position', 'delegate_type', 'qr_token', 'check_in_status', 'check_in_time', 'checked_in_by'];
  var missing = required.filter(function (name) { return index[name] === undefined; });
  if (missing.length) throw new Error('Thiếu cột trong Google Sheets: ' + missing.join(', '));
  return { sheet: sheet, index: index, rows: values.slice(1) };
}

// Map both the technical English headers and the Vietnamese labels used by BTC
// to the canonical keys consumed by this script and the Netlify app.
function headerIndex_(headers) {
  var aliases = {
    delegate_id: ['delegate_id', 'delegate id', 'mã đại biểu', 'mã số đại biểu', 'mã đb'],
    full_name: ['full_name', 'full name', 'họ tên', 'họ và tên', 'tên đại biểu', 'họ và tên đại biểu'],
    email: ['email', 'email address', 'địa chỉ email', 'email liên hệ'],
    unit: ['unit', 'đơn vị', 'lớp', 'đơn vị/lớp', 'chi đoàn/lớp'],
    position: ['position', 'chức vụ', 'vai trò'],
    delegate_type: ['delegate_type', 'delegate type', 'tư cách', 'tư cách đại biểu', 'loại đại biểu'],
    registration_source: ['registration_source', 'registration source', 'nguồn đăng ký', 'hình thức đăng ký'],
    registration_time: ['registration_time', 'registration time', 'thời gian đăng ký', 'ngày đăng ký'],
    qr_token: ['qr_token', 'qr token', 'mã token qr', 'token qr', 'mã xác thực'],
    qr_image_url: ['qr_image_url', 'qr image url', 'đường dẫn qr', 'link ảnh qr', 'url ảnh qr'],
    qr_code: ['qr_code', 'qr code', 'ảnh qr', 'mã qr hiển thị', 'qr code image'],
    check_in_status: ['check_in_status', 'check in status', 'trạng thái điểm danh', 'trạng thái check in', 'trạng thái hiện diện'],
    check_in_time: ['check_in_time', 'check in time', 'thời gian điểm danh', 'thời gian check in'],
    checked_in_by: ['checked_in_by', 'checked in by', 'người điểm danh', 'nhân viên điểm danh', 'người xác nhận'],
    email_sent: ['email_sent', 'email sent', 'đã gửi email', 'email đã gửi'],
    email_sent_at: ['email_sent_at', 'email sent at', 'thời gian gửi email'],
    notes: ['notes', 'ghi chú'],
    // Optional demographic fields used by the credentials-committee (thẩm tra tư cách đại biểu) stats panel.
    // These are NOT in the "required" list anywhere, so sheets without them keep working unchanged.
    gender: ['gender', 'giới tính'],
    ethnicity: ['ethnicity', 'dân tộc'],
    religion: ['religion', 'tôn giáo'],
    date_of_birth: ['date_of_birth', 'date of birth', 'dob', 'ngày sinh', 'tháng, ngày, năm sinh', 'tháng ngày năm sinh']
  };
  var normalized = headers.map(normalizeHeader_);
  var result = {};
  Object.keys(aliases).forEach(function (canonical) {
    var accepted = aliases[canonical].map(normalizeHeader_);
    var index = normalized.findIndex(function (header) { return accepted.indexOf(header) !== -1; });
    if (index !== -1) result[canonical] = index;
  });
  return result;
}

function toPublicDelegate_(row, idx) {
  return {
    delegate_id: String(row[idx.delegate_id] || ''),
    full_name: String(row[idx.full_name] || ''),
    unit: String(row[idx.unit] || ''),
    position: String(row[idx.position] || ''),
    delegate_type: String(row[idx.delegate_type] || ''),
    check_in_status: String(row[idx.check_in_status] || 'PENDING').trim().toUpperCase(),
    check_in_time: String(row[idx.check_in_time] || ''),
    checked_in_by: String(row[idx.checked_in_by] || ''),
    // Optional — '' if the Delegates sheet doesn't have these columns yet.
    gender: String(row[idx.gender] || ''),
    ethnicity: String(row[idx.ethnicity] || ''),
    religion: String(row[idx.religion] || ''),
    date_of_birth: String(row[idx.date_of_birth] || '')
  };
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function safeEquals_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function columnToLetter_(column) {
  var letter = '';
  while (column > 0) {
    var temp = (column - 1) % 26;
    letter = String.fromCharCode(temp + 65) + letter;
    column = (column - temp - 1) / 26;
  }
  return letter;
}

/** Run manually once to verify spreadsheet access and required column names. */
function testSheetConnection() {
  var result = readDelegates_();
  Logger.log('Sheet: %s | Delegates: %s', result.sheet.getName(), result.rows.length);
  SpreadsheetApp.getUi().alert('Kết nối thành công với tab ' + result.sheet.getName() + '. Số đại biểu hiện có: ' + result.rows.length);
}
