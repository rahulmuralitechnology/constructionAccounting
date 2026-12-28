import { describe, expect, it } from 'vitest';
import {
  SpreadsheetError,
  buildXlsx,
  columnIndexToLetters,
  columnLettersToIndex,
  crc32,
  decodeUtf8,
  encodeUtf8,
  excelSerialToIsoDate,
  isoDateToExcelSerial,
  parseCsv,
  parseSpreadsheet,
  parseXlsx,
  serializeCsv,
} from './spreadsheet';

/** Pure-TS RFC 1951 non-compressed DEFLATE block wrapper for unit testing method-8 ZIP handling without Node imports. */
function wrapDeflateStoredBlock(raw: Uint8Array): Uint8Array {
  const len = raw.length;
  const nlen = ~len & 0xffff;
  const out = new Uint8Array(5 + len);
  out[0] = 0x01; // BFINAL=1, BTYPE=00 (uncompressed DEFLATE block)
  out[1] = len & 0xff;
  out[2] = (len >>> 8) & 0xff;
  out[3] = nlen & 0xff;
  out[4] = (nlen >>> 8) & 0xff;
  out.set(raw, 5);
  return out;
}

function unwrapDeflateStoredBlock(compressed: Uint8Array): Uint8Array {
  const len = compressed[1]! | (compressed[2]! << 8);
  return compressed.subarray(5, 5 + len);
}

function buildDeflatedZip(entries: { name: string; data: Uint8Array }[]): Uint8Array {
  const prepared = entries.map((entry) => {
    const nameBytes = encodeUtf8(entry.name);
    const compressed = wrapDeflateStoredBlock(entry.data);
    return {
      nameBytes,
      rawLen: entry.data.length,
      compressed,
      crc: crc32(entry.data),
      offset: 0,
    };
  });

  let total = 22;
  for (const item of prepared) {
    total += 30 + item.nameBytes.length + item.compressed.length + 46 + item.nameBytes.length;
  }

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let pos = 0;

  for (const item of prepared) {
    item.offset = pos;
    view.setUint32(pos, 0x04034b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 0x0800, true);
    view.setUint16(pos + 8, 8, true); // DEFLATE
    view.setUint32(pos + 14, item.crc, true);
    view.setUint32(pos + 18, item.compressed.length, true);
    view.setUint32(pos + 22, item.rawLen, true);
    view.setUint16(pos + 26, item.nameBytes.length, true);
    out.set(item.nameBytes, pos + 30);
    pos += 30 + item.nameBytes.length;
    out.set(item.compressed, pos);
    pos += item.compressed.length;
  }

  const cdOffset = pos;
  for (const item of prepared) {
    view.setUint32(pos, 0x02014b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 20, true);
    view.setUint16(pos + 8, 0x0800, true);
    view.setUint16(pos + 10, 8, true);
    view.setUint32(pos + 16, item.crc, true);
    view.setUint32(pos + 20, item.compressed.length, true);
    view.setUint32(pos + 24, item.rawLen, true);
    view.setUint16(pos + 28, item.nameBytes.length, true);
    view.setUint32(pos + 42, item.offset, true);
    out.set(item.nameBytes, pos + 46);
    pos += 46 + item.nameBytes.length;
  }

  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 8, prepared.length, true);
  view.setUint16(pos + 10, prepared.length, true);
  view.setUint32(pos + 12, pos - cdOffset, true);
  view.setUint32(pos + 16, cdOffset, true);
  return out;
}

describe('spreadsheet utility', () => {
  describe('CSV parsing and serialization', () => {
    it('handles BOM, CRLF/LF, commas inside quoted numbers, escaped quotes, and embedded newlines', () => {
      const csv =
        '\uFEFFDate,Narration,Reference,Withdrawal,Balance\r\n' +
        '2026-10-15,"Payment to ""UltraTech""\nCement Depot",CHQ-7001,"24,000.00","76,000.00"\r\n' +
        '2026-10-18,Bank Charges ₹590,,590.00,"75,410.00"\n';

      const rows = parseCsv(csv);
      expect(rows).toEqual([
        ['Date', 'Narration', 'Reference', 'Withdrawal', 'Balance'],
        [
          '2026-10-15',
          'Payment to "UltraTech"\nCement Depot',
          'CHQ-7001',
          '24,000.00',
          '76,000.00',
        ],
        ['2026-10-18', 'Bank Charges ₹590', '', '590.00', '75,410.00'],
      ]);
    });

    it('round-trips rows through serializeCsv and parseCsv including UTF-8 bytes', () => {
      const input = [
        ['Party', 'Amount', 'Notes'],
        ['Sri Sai, Builders', 124500, 'Cheque "7001" cleared'],
        ['Metro Traders', 0, 'Line 1\nLine 2 · ₹'],
      ];
      const csvText = serializeCsv(input, { bom: true, lineEnding: '\n' });
      expect(csvText.startsWith('\uFEFF')).toBe(true);
      const parsedFromBytes = parseCsv(encodeUtf8(csvText));
      expect(parsedFromBytes).toEqual([
        ['Party', 'Amount', 'Notes'],
        ['Sri Sai, Builders', '124500', 'Cheque "7001" cleared'],
        ['Metro Traders', '0', 'Line 1\nLine 2 · ₹'],
      ]);
    });

    it('rejects unterminated quotes cleanly', () => {
      expect(() => parseCsv('a,"unclosed\nline')).toThrow(SpreadsheetError);
    });

    it('decodes UTF-8 BOM and UTF-16LE BOM byte streams', () => {
      const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...encodeUtf8('Hello ₹')]);
      expect(decodeUtf8(utf8Bom)).toBe('Hello ₹');

      const utf16Le = new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0x2c, 0x00, 0x42, 0x00]);
      expect(parseCsv(utf16Le)).toEqual([['A', 'B']]);
    });
  });

  describe('OOXML .xlsx writer and reader', () => {
    it('converts column coordinates and Excel dates accurately', () => {
      expect(columnIndexToLetters(0)).toBe('A');
      expect(columnIndexToLetters(25)).toBe('Z');
      expect(columnIndexToLetters(26)).toBe('AA');
      expect(columnIndexToLetters(702)).toBe('AAA');

      expect(columnLettersToIndex('A')).toBe(0);
      expect(columnLettersToIndex('Z')).toBe(25);
      expect(columnLettersToIndex('AA')).toBe(26);
      expect(columnLettersToIndex('AAA')).toBe(702);

      const dt = new Date(Date.UTC(2026, 9, 23));
      const serial = isoDateToExcelSerial(dt);
      expect(excelSerialToIsoDate(serial)).toBe('2026-10-23');
    });

    it('round-trips multi-sheet workbooks with shared strings, dates, numbers, booleans, and wide columns', () => {
      const wideRow = new Array<string>(28).fill('');
      wideRow[0] = 'Start';
      wideRow[27] = 'Col AB';

      const bytes = buildXlsx([
        {
          name: 'HDFC Statement / Oct:26',
          rows: [
            ['Date', 'Narration', 'Reference', 'Withdrawal', 'Verified'],
            [
              new Date(Date.UTC(2026, 9, 15)),
              'M/s A & B <Suppliers> "HQ"',
              'CHQ-7001',
              24000,
              true,
            ],
            [new Date(Date.UTC(2026, 9, 18)), 'Bank Charges ₹590', null, 590.5, false],
          ],
        },
        {
          name: 'Extra',
          rows: [wideRow],
        },
      ]);

      // Must work with zero inflateRaw (method 0 STORED).
      const parsed = parseXlsx(bytes);
      expect(parsed.sheets).toHaveLength(2);
      expect(parsed.sheets[0]!.name).toBe('HDFC Statement   Oct 26');
      expect(parsed.sheets[0]!.rows).toEqual([
        ['Date', 'Narration', 'Reference', 'Withdrawal', 'Verified'],
        ['2026-10-15', 'M/s A & B <Suppliers> "HQ"', 'CHQ-7001', '24000', 'TRUE'],
        ['2026-10-18', 'Bank Charges ₹590', '', '590.5', 'FALSE'],
      ]);
      expect(parsed.sheets[1]!.rows[0]![0]).toBe('Start');
      expect(parsed.sheets[1]!.rows[0]![27]).toBe('Col AB');
    });

    it('parses DEFLATE-compressed .xlsx files with inline strings, rich text shared strings, and custom date formats', () => {
      const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
        <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <sheets><sheet name="Statement" sheetId="1" r:id="rId1"/></sheets>
        </workbook>`;
      const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
          <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
          <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
        </Relationships>`;
      const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
        <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <numFmts count="1"><numFmt numFmtId="170" formatCode="dd-mmm-yyyy"/></numFmts>
          <cellXfs count="2">
            <xf numFmtId="0"/>
            <xf numFmtId="170" applyNumberFormat="1"/>
          </cellXfs>
        </styleSheet>`;
      const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8"?>
        <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="1" uniqueCount="1">
          <si><r><t>UltraTech </t></r><r><t>Cement</t></r><rPh sb="0" eb="1"><t>ignored</t></rPh></si>
        </sst>`;
      const sheetXml = `<?xml version="1.0" encoding="UTF-8"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData>
            <row r="1">
              <c r="A1" t="inlineStr"><is><t>Date</t></is></c>
              <c r="B1" t="inlineStr"><is><t>Party</t></is></c>
              <c r="D1" t="inlineStr"><is><t>Amount</t></is></c>
            </row>
            <row r="2">
              <c r="A2" s="1"><v>${isoDateToExcelSerial(new Date(Date.UTC(2026, 9, 20)))}</v></c>
              <c r="B2" t="s"><v>0</v></c>
              <c r="D2"><v>24000</v></c>
            </row>
          </sheetData>
        </worksheet>`;

      const zipped = buildDeflatedZip([
        { name: 'xl/workbook.xml', data: encodeUtf8(workbookXml) },
        { name: 'xl/_rels/workbook.xml.rels', data: encodeUtf8(relsXml) },
        { name: 'xl/styles.xml', data: encodeUtf8(stylesXml) },
        { name: 'xl/sharedStrings.xml', data: encodeUtf8(sharedStringsXml) },
        { name: 'xl/worksheets/sheet1.xml', data: encodeUtf8(sheetXml) },
      ]);

      expect(() => parseXlsx(zipped)).toThrow(/DEFLATE/i);
      const parsed = parseXlsx(zipped, { inflateRaw: unwrapDeflateStoredBlock });
      expect(parsed.sheets[0]!.rows).toEqual([
        ['Date', 'Party', '', 'Amount'],
        ['2026-10-20', 'UltraTech Cement', '', '24000'],
      ]);
    });

    it('detects legacy .xls files via parseSpreadsheet', () => {
      const legacyBytes = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
      expect(() => parseSpreadsheet({ fileName: 'stmt.xls', bytes: legacyBytes })).toThrow(
        /Legacy \.xls/i,
      );
    });
  });
});
