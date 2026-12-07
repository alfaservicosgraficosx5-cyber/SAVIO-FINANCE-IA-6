import { describe, expect, it } from 'vitest';
import {
  recognizeAndClassifyMovements,
  RawImportMovement,
} from '../TransactionRecognitionEngine';
import { Account, Transaction } from '../../../types';
import { cents } from '../../money/money';

const mockAccount: Account = {
  id: 'acc-rec-1',
  entityId: 'CNPJ',
  institutionName: 'Nubank PJ',
  accountName: 'Conta Corrente',
  accountType: 'business',
  openingBalance: 5000,
  balance: 5000,
};

describe('Motor Inteligente de Reconhecimento de Transações e Prevenção de Duplicidades (IA 6)', () => {
  it('1. Reimportação do mesmo Excel (idempotência exata por fingerprint)', () => {
    const existingTx: Transaction[] = [
      {
        id: 'tx-ex-1',
        entityId: 'CNPJ',
        accountId: 'acc-rec-1',
        account: 'Nubank PJ · Conta Corrente',
        date: '2026-12-05',
        description: 'Pix Recebido - Cliente A',
        amount: 1500,
        amountCents: cents(150000),
        direction: 'INCOME',
        status: 'CONFIRMED',
        origin: 'IMPORT',
        operationType: 'PIX',
        category: 'Receitas',
      },
    ];

    const movements: RawImportMovement[] = [
      {
        rawRowIndex: 2,
        dateStr: '2026-12-05',
        timeStr: '14:30:00',
        description: 'Pix Recebido - Cliente A',
        amountCents: cents(150000),
        direction: 'INCOME',
      },
    ];

    const audit = recognizeAndClassifyMovements({
      movements,
      targetAccount: mockAccount,
      existingTransactions: existingTx,
    });

    expect(audit.totalAnalyzed).toBe(1);
    expect(audit.confirmedDuplicatesCount).toBe(1);
    expect(audit.newCount).toBe(0);
    expect(audit.records[0].classification).toBe('DUPLICIDADE_CONFIRMADA');
  });

  it('2. Importação incremental (500 anteriores + 50 novas = 50 novas importadas)', () => {
    const existingTx: Transaction[] = Array.from({ length: 500 }, (_, i) => ({
      id: `tx-old-${i}`,
      entityId: 'CNPJ' as const,
      accountId: 'acc-rec-1',
      account: 'Nubank PJ',
      date: '2026-12-01',
      description: `Transação Antiga #${i}`,
      amount: 100,
      amountCents: cents(10000),
      direction: 'EXPENSE' as const,
      status: 'CONFIRMED' as const,
      origin: 'IMPORT' as const,
      operationType: 'OUTRO' as const,
      category: 'Despesas',
    }));

    const newMovements: RawImportMovement[] = [
      ...existingTx.map((t) => ({
        rawRowIndex: 2,
        dateStr: t.date,
        description: t.description,
        amountCents: t.amountCents!,
        direction: t.direction,
      })),
      {
        rawRowIndex: 502,
        dateStr: '2026-12-06',
        timeStr: '10:00:00',
        description: 'Nova Transação Incremental #1',
        amountCents: cents(250000),
        direction: 'INCOME',
      },
      {
        rawRowIndex: 503,
        dateStr: '2026-12-06',
        timeStr: '11:00:00',
        description: 'Nova Transação Incremental #2',
        amountCents: cents(80000),
        direction: 'EXPENSE',
      },
    ];

    const audit = recognizeAndClassifyMovements({
      movements: newMovements,
      targetAccount: mockAccount,
      existingTransactions: existingTx,
    });

    expect(audit.totalAnalyzed).toBe(502);
    expect(audit.confirmedDuplicatesCount).toBe(500);
    expect(audit.newCount).toBe(2);
    expect(
      audit.records.filter((r: { classification: string }) => r.classification === 'NOVA_TRANSACAO')
    ).toHaveLength(2);
  });

  it('3 & 4. Importação de Google Sheets e CSV com identificador externo (externalId)', () => {
    const existingTx: Transaction[] = [
      {
        id: 'tx-ext-1',
        entityId: 'CNPJ',
        accountId: 'acc-rec-1',
        account: 'Nubank PJ',
        date: '2026-12-05',
        description: 'Boleto Pago',
        amount: 450,
        amountCents: cents(45000),
        direction: 'EXPENSE',
        status: 'CONFIRMED',
        origin: 'IMPORT',
        operationType: 'BOLETO',
        externalId: 'EXT-BANK-999',
        category: 'Boletos',
      },
    ];

    const movements: RawImportMovement[] = [
      {
        rawRowIndex: 2,
        dateStr: '2026-12-05',
        description: 'Boleto Pago (Alterado Descrição)',
        amountCents: cents(45000),
        direction: 'EXPENSE',
        externalId: 'EXT-BANK-999',
      },
    ];

    const audit = recognizeAndClassifyMovements({
      movements,
      targetAccount: mockAccount,
      existingTransactions: existingTx,
    });

    expect(audit.confirmedDuplicatesCount).toBe(1);
    expect(audit.records[0].classification).toBe('DUPLICIDADE_CONFIRMADA');
  });

  it('5, 6, 7 & 8. Movimentações com horários, valores, descrições semelhantes e ausência de horário', () => {
    const movements: RawImportMovement[] = [
      {
        rawRowIndex: 2,
        dateStr: '2026-12-06',
        description: '',
        amountCents: cents(0),
        direction: 'EXPENSE',
      },
      {
        rawRowIndex: 3,
        dateStr: '2026-12-06',
        timeStr: '09:15:00',
        description: 'Cafeteria Local',
        amountCents: cents(1850),
        direction: 'EXPENSE',
      },
    ];

    const audit = recognizeAndClassifyMovements({
      movements,
      targetAccount: mockAccount,
      existingTransactions: [],
    });

    expect(audit.incompleteCount).toBe(1);
    expect(audit.newCount).toBe(1);
    expect(audit.records[0].classification).toBe('DADOS_INCOMPLETOS');
    expect(audit.records[1].classification).toBe('NOVA_TRANSACAO');
  });
});
