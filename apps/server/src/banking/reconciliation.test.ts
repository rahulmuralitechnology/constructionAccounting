import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  buildXlsx,
  crc32,
  encodeUtf8,
  isoDateToExcelSerial,
  parseBankStatement,
  parseXlsx,
} from '@ledgerworks/domain';

function buildRealDeflatedZip(entries: { name: string; data: Uint8Array }[]): Uint8Array {
  const prepared = entries.map((entry) => {
    const nameBytes = encodeUtf8(entry.name);
    const compressed = deflateRawSync(entry.data);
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
    view.setUint16(pos + 8, 8, true); // real DEFLATE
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

describe('server xlsx DEFLATE statement parsing', () => {
  it('[FR-007] [evidence:unit_test] parses real zlib-deflated .xlsx statement files using inflateRawSync', () => {
    const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
      <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets><sheet name="HDFC" sheetId="1" r:id="rId1"/></sheets>
      </workbook>`;
    const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
        <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
      </Relationships>`;
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
      <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <cellXfs count="2">
          <xf numFmtId="0"/>
          <xf numFmtId="14" applyNumberFormat="1"/>
        </cellXfs>
      </styleSheet>`;
    const sheetXml = `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1">
            <c r="A1" t="inlineStr"><is><t>Date</t></is></c>
            <c r="B1" t="inlineStr"><is><t>Narration</t></is></c>
            <c r="C1" t="inlineStr"><is><t>Chq./Ref.No.</t></is></c>
            <c r="D1" t="inlineStr"><is><t>Withdrawal Amt.</t></is></c>
            <c r="E1" t="inlineStr"><is><t>Deposit Amt.</t></is></c>
            <c r="F1" t="inlineStr"><is><t>Closing Balance</t></is></c>
          </row>
          <row r="2">
            <c r="A2" s="1"><v>${isoDateToExcelSerial(new Date(Date.UTC(2026, 9, 15)))}</v></c>
            <c r="B2" t="inlineStr"><is><t>CHQ PAID ULTRATECH</t></is></c>
            <c r="C2" t="inlineStr"><is><t>CHQ-7001</t></is></c>
            <c r="D2"><v>24000</v></c>
            <c r="F2"><v>76000</v></c>
          </row>
        </sheetData>
      </worksheet>`;

    const deflated = buildRealDeflatedZip([
      { name: 'xl/workbook.xml', data: encodeUtf8(workbookXml) },
      { name: 'xl/_rels/workbook.xml.rels', data: encodeUtf8(relsXml) },
      { name: 'xl/styles.xml', data: encodeUtf8(stylesXml) },
      { name: 'xl/worksheets/sheet1.xml', data: encodeUtf8(sheetXml) },
    ]);

    const parsed = parseBankStatement({
      format: 'hdfc',
      fileName: 'hdfc-deflated.xlsx',
      fileBytes: deflated,
      inflateRaw: inflateRawSync,
    });
    expect(parsed.kind).toBe('xlsx');
    expect(parsed.derivedClosingBalancePaise).toBe(7_600_000);
    expect(parsed.lines[0]).toMatchObject({
      txnDate: '2026-10-15',
      reference: 'CHQ-7001',
      debitPaise: 2_400_000,
    });

    // Also confirm buildXlsx output parses cleanly with inflateRawSync passed
    const storedXlsx = buildXlsx([['Header'], ['Value']]);
    expect(parseXlsx(storedXlsx, { inflateRaw: inflateRawSync }).sheets[0]!.rows).toEqual([
      ['Header'],
      ['Value'],
    ]);
  });
});
