import { parseNetCoResultCsv, toNetCoBatchCsv } from './netco-csv.js';

describe('NetCo batch CSV', () => {
  it('quotes CSV fields and parses quoted commas, quotes, and newlines', () => {
    const upload = toNetCoBatchCsv([
      {
        reference: 'PL,"1"',
        account: 'NC-5001',
        amount: '10.00',
      },
    ]);
    expect(upload).toBe('reference,account,amount\n"PL,""1""",NC-5001,10.00\n');

    expect(
      parseNetCoResultCsv(
        'reference,status,error_code,biller_reference\r\n' +
          '"PL,""1""",PAID,,"receipt,\n1"\r\n',
      ),
    ).toEqual([
      {
        reference: 'PL,"1"',
        status: 'PAID',
        errorCode: '',
        billerReference: 'receipt,\n1',
      },
    ]);
  });

  it.each([
    'reference,status,error_code\n',
    'reference,status,error_code,biller_reference\nPL,UNKNOWN,,x\n',
    'reference,status,error_code,biller_reference\nPL,PAID,,\n',
    'reference,status,error_code,biller_reference\nPL,REFUSED,,\nPL,REFUSED,,\n',
    'reference,status,error_code,biller_reference\n"PL,PAID,,x\n',
  ])('rejects malformed or ambiguous result files', (content) => {
    expect(() => parseNetCoResultCsv(content)).toThrow();
  });
});
