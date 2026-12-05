import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = __dirname;

function readRootFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf-8');
}

describe('Auditoria Estática & Invariantes de Segurança — firestore.rules', () => {
  const rulesText = readRootFile('firestore.rules');
  const blueprint = JSON.parse(readRootFile('firebase-blueprint.json')) as {
    firestore: Record<string, unknown>;
    entities: Record<string, { required?: string[] }>;
  };
  const securitySpec = readRootFile('security_spec.md');

  it('inicia com negação padrão explícita e não contém regras permissivas abertas', () => {
    expect(rulesText).toContain("rules_version = '2';");
    expect(rulesText).toMatch(/match \/\{document=\*\*\}[\s\S]*allow read, write: if false;/);
    expect(rulesText).not.toMatch(/allow\s+(read|write|get|list|create|update|delete)\s*:\s*if\s+true\s*;/);
  });

  it('bloqueia listagem do diretório /users e exige autenticação de owner para escritas', () => {
    expect(rulesText).toContain('allow list: if false;');
    expect(rulesText).toContain('function isVerifiedOwner(uid) {\n      return isOwner(uid);\n    }');
    expect(rulesText).toContain('request.auth != null;');
    expect(rulesText).toContain('isSignedIn() && request.auth.uid == uid');
    expect(rulesText).toContain('resource.data.ownerUid == request.auth.uid');
  });

  it('protege imutabilidade de ownerUid/id/createdAt e mantém backups imutáveis após criação', () => {
    expect(rulesText).toContain('preservesImmutableOwnerAndCreated');
    expect(rulesText).toContain('request.resource.data.ownerUid == resource.data.ownerUid');
    expect(rulesText).toContain('request.resource.data.createdAt == resource.data.createdAt');
    expect(rulesText).toMatch(/match \/backups\/\{backupId\}[\s\S]*allow update: if false;/);
  });

  it('valida IDs de documento, enums críticos, limites de tamanho e rejeita chaves desconhecidas (hasOnly/hasAll)', () => {
    expect(rulesText).toContain('function isValidId(id)');
    expect(rulesText).toContain("!(id in ['.', '..'])");
    expect(rulesText).toContain('data.keys().hasAll(');
    expect(rulesText).toContain('data.keys().hasOnly(');
    expect(rulesText).toContain('isBoundedStr(data.payloadJson, 2, 850000)');
    expect(rulesText).toContain("val is string && (val == 'CPF' || val == 'CNPJ')");
    expect(rulesText).toContain('isEntityScopePair(data.entityId)');
  });

  it('cobre todas as 13 coleções especificadas em firebase-blueprint.json e documenta a matriz Dirty Dozen', () => {
    const collections = [
      'users/{uid}',
      'accounts/{accountId}',
      'transactions/{txId}',
      'creditCards/{cardId}',
      'boletos/{boletoId}',
      'debts/{debtId}',
      'assets/{assetId}',
      'documents/{docId}',
      'salaries/{salaryDocId}',
      'budgets/{budgetId}',
      'categoryRules/{ruleId}',
      'settings/{settingId}',
      'backups/{backupId}',
    ];

    expect(Object.keys(blueprint.firestore)).toHaveLength(13);
    for (const colMatch of collections) {
      expect(rulesText, `Coleção ausente nas regras: ${colMatch}`).toContain(colMatch);
    }

    expect(securitySpec).toContain('Dirty Dozen');
    expect(securitySpec).toContain('DENIED');

    // Schema synchronicity for ETAPA 1–10 and transfer/import reconciliation fields
    for (const field of [
      'isCardBillPayment',
      'incomeOrigin',
      'incomeSourceName',
      'installmentCurrent',
      'installmentTotal',
      'interestRate',
      'totalInstallments',
      'paidInstallments',
      'nextDueDate',
      'destinationAccountId',
      'crossEntityNature',
      'importBatchId',
      'notes',
    ]) {
      expect(rulesText, `Campo ausente em firestore.rules: ${field}`).toContain(field);
    }
  });

  it('garante que todos os serializers em cloudSyncService emitem chaves obrigatórias e nenhuma chave fora da allowlist de firestore.rules', async () => {
    const {
      serializeTransactionDoc,
      serializeAccountDoc,
      serializeCategoryRuleDoc,
      serializeCreditCardDoc,
      serializeBoletoDoc,
      serializeDebtDoc,
      serializeAssetDoc,
      serializeDocumentMetaDoc,
      serializeBudgetDoc,
      serializeSettingsDoc,
    } = await import('./src/services/cloudSyncService');

    const extractList = (fnName: string, method: 'hasAll' | 'hasOnly'): string[] => {
      const fnMatch = rulesText.match(
        new RegExp(`function ${fnName}\\([\\s\\S]*?${method}\\(\\[([\\s\\S]*?)\\]\\)`)
      );
      expect(fnMatch, `Não foi possível extrair ${method} de ${fnName}`).not.toBeNull();
      return Array.from(fnMatch![1].matchAll(/'([^']+)'/g)).map((m) => m[1]);
    };

    const assertMatchesRules = (fnName: string, docObj: Record<string, unknown>) => {
      const required = extractList(fnName, 'hasAll');
      const allowed = new Set(extractList(fnName, 'hasOnly'));
      for (const reqKey of required) {
        expect(docObj, `Campo obrigatório ausente em ${fnName}: ${reqKey}`).toHaveProperty(reqKey);
      }
      for (const key of Object.keys(docObj)) {
        expect(allowed.has(key), `Campo não permitido em firestore.rules (${fnName}): ${key}`).toBe(true);
      }
    };

    const nowIso = '2026-11-23T12:00:00.000Z';

    assertMatchesRules(
      'isValidTransaction',
      serializeTransactionDoc(
        'uid-test-1',
        {
          id: 'tx-1',
          entityId: 'CNPJ',
          accountId: 'acc-bb-pj',
          date: '2026-11-23',
          description: 'Transferência entre contas',
          originalDescription: 'PIX RECEBIDO',
          category: 'Transferência',
          account: 'Banco do Brasil · Conta PJ',
          amount: 250.5,
          amountCents: 25050 as never,
          direction: 'EXPENSE',
          status: 'CONFIRMED',
          origin: 'IMPORT',
          isInternalTransfer: true,
          isCardBillPayment: false,
          incomeOrigin: 'mei',
          incomeSourceName: 'MEI',
          incomeSourceId: 'src-1',
          installmentCurrent: 1,
          installmentTotal: 3,
          confidenceScore: 0.95,
          reviewRequired: false,
          operationType: 'PIX',
          counterparty: 'Fornecedor',
          externalId: 'doc-12345',
          salaryRecordId: 'sal-1',
          transferId: 'trf-1',
          destinationAccountId: 'acc-nubank-pf',
          crossEntityNature: 'RETIRADA_SOCIO',
          importBatchId: 'batch-bb-2026-11',
          notes: 'Retirada mensal para conta PF',
          idempotencyKey: 'idem-1',
          reversedTransactionId: 'tx-0',
          reversalTransactionId: 'tx-2',
          cancelledAt: '2026-11-23T10:00:00.000Z',
          cancellationReason: 'Teste',
          purchaseDate: '2026-11-20',
          postingDate: '2026-11-21',
          billingCycleYm: '2026-11',
          billingClosingDate: '2026-11-25',
          billingDueDate: '2026-12-02',
          cardEntryKind: 'PURCHASE',
          installmentGroupId: 'grp-1',
          import_hash: 'a'.repeat(64),
        },
        nowIso
      )
    );

    assertMatchesRules(
      'isValidAccount',
      serializeAccountDoc(
        'uid-test-1',
        {
          id: 'acc-bb-pj',
          entityId: 'CNPJ',
          institutionName: 'Banco do Brasil',
          bankCode: '001',
          accountName: 'Conta PJ',
          accountType: 'business',
          openingBalance: 100,
          balance: 500,
          archived: false,
          linkedGoogleSheet: {
            spreadsheetId: 'sheet-123',
            sheetTabName: 'Extrato',
            autoSyncOnLoad: true,
          },
        },
        nowIso
      )
    );

    assertMatchesRules(
      'isValidCategoryRule',
      serializeCategoryRuleDoc(
        'uid-test-1',
        {
          id: 'rule-1',
          keyword: 'AMAZON',
          category: 'Compras',
          category_id: 'Compras',
          profile: 'CNPJ',
          entityId: 'CNPJ',
          card_id: 'card-1',
          direction: 'EXPENSE',
          createdAt: '2026-11-24T12:00:00.000Z',
        },
        nowIso
      )
    );

    assertMatchesRules(
      'isValidCreditCard',
      serializeCreditCardDoc(
        'uid-test-1',
        {
          id: 'card-1',
          entityId: 'CPF',
          institutionName: 'RecargaPay',
          bankCode: '380',
          linkedAccountId: 'acc-1',
          cardName: 'Visa RecargaPay',
          last4: '8623',
          limit: 3132.52,
          closingDay: 24,
          dueDay: 1,
          currentInvoiceAmount: 1713.04,
          status: 'OPEN',
        },
        nowIso
      )
    );

    assertMatchesRules(
      'isValidBoleto',
      serializeBoletoDoc(
        'uid-test-1',
        {
          id: 'bol-1',
          beneficiario: 'Energia',
          pagador: 'Savio',
          instituicao: 'Banco do Brasil',
          linhaDigitavel: '123456',
          vencimento: '2026-12-01',
          valorOriginal: 180.5,
          descricao: 'Conta de luz',
          status: 'PENDING',
          entityId: 'CPF',
          category: 'Moradia',
        },
        nowIso
      )
    );

    assertMatchesRules(
      'isValidDebt',
      serializeDebtDoc(
        'uid-test-1',
        {
          id: 'debt-1',
          entityId: 'CNPJ',
          creditorName: 'Banco X',
          description: 'Capital de giro',
          originalAmount: 10000,
          outstandingAmount: 4500,
          dueDay: 15,
          status: 'ACTIVE',
        },
        nowIso
      )
    );

    assertMatchesRules(
      'isValidAsset',
      serializeAssetDoc(
        'uid-test-1',
        {
          id: 'asset-1',
          entityId: 'CPF',
          assetType: 'Reserva',
          institutionName: 'Nubank',
          description: 'Caixinha Reserva',
          currentValue: 5000,
          valuationDate: '2026-11-24',
        },
        nowIso
      )
    );

    assertMatchesRules(
      'isValidDocumentMeta',
      serializeDocumentMetaDoc(
        'uid-test-1',
        {
          id: 'doc-1',
          name: 'fatura_recargapay.pdf',
          type: 'PDF',
          date: '2026-11-24',
          size: '120 KB',
          status: 'PROCESSED',
          hasBlob: true,
        },
        nowIso
      )
    );

    assertMatchesRules(
      'isValidBudget',
      serializeBudgetDoc(
        'uid-test-1',
        {
          id: 'bud-1',
          entityScope: 'CPF',
          category: 'Alimentação',
          limitCents: 150000 as never,
          limitAmount: 1500,
          updatedAt: nowIso,
        },
        nowIso
      )
    );

    const { PREDEFINED_VISUAL_THEMES } = await import('./src/utils/visualTheme');
    const settingsDoc = serializeSettingsDoc(
      'uid-test-1',
      {
        theme: 'dark',
        density: 'standard',
        zoom: '100%',
        visualCustomization: {
          activeThemeId: 'custom-exec',
          mode: 'dark',
          colors: { ...PREDEFINED_VISUAL_THEMES[5].colors },
          components: { ...PREDEFINED_VISUAL_THEMES[5].components },
          customThemes: [
            {
              ...PREDEFINED_VISUAL_THEMES[1],
              id: 'custom-exec',
              name: 'Executivo Custom',
              isBuiltIn: false,
              updatedAt: nowIso,
            },
          ],
          updatedAt: nowIso,
        },
      },
      nowIso
    );
    assertMatchesRules('isValidSettingsDoc', settingsDoc);
    expect(rulesText).toContain('isValidVisualCustomization');
    expect(settingsDoc).toHaveProperty('visualCustomization');

    // Regression: exact 29-field imported card installment transaction payload (tr-imp-045c9208-3fd1-4e0d-87c7-844d9056db6c)
    const importedCardInstallment = serializeTransactionDoc(
      'e4RkYVtM8QXTe9v9neVGTgu0bDk2',
      {
        id: 'tr-imp-045c9208-3fd1-4e0d-87c7-844d9056db6c',
        entityId: 'CNPJ',
        accountId: 'card-12345678901234567890123456789012345',
        creditCardId: 'card-12345678901234567890123456789012345',
        date: '2026-11-15',
        description: 'LOJA TESTE 1/3',
        originalDescription: 'LOJA TESTE 1/3',
        category: 'Vestuário',
        account: 'RecargaPay · Visa Black',
        amountCents: 15000 as never,
        amount: 150,
        direction: 'EXPENSE',
        status: 'CONFIRMED',
        origin: 'IMPORT',
        installmentCurrent: 1,
        installmentTotal: 3,
        operationType: 'CARTAO',
        importBatchId: 'imp-1234567890',
        idempotencyKey: 'key-1234567890123',
        purchaseDate: '2026-11-10',
        postingDate: '2026-11-15',
        billingCycleYm: '2026-11',
        billingClosingDate: '2026-11-24',
        billingDueDate: '2026-12-01',
        cardEntryKind: 'INSTALLMENT',
        import_hash: 'b'.repeat(64),
      },
      nowIso
    );
    assertMatchesRules('isValidTransaction', importedCardInstallment);
    expect(Object.keys(importedCardInstallment)).toHaveLength(29);
    expect(importedCardInstallment).toHaveProperty('import_hash', 'b'.repeat(64));

    // Regression: exact 27-field imported card PURCHASE transaction payload (tr-imp-00889b52-e874-42d4-b9f8-fa5432cdbd80)
    const importedCardPurchase = serializeTransactionDoc(
      'e4RkYVtM8QXTe9v9neVGTgu0bDk2',
      {
        id: 'tr-imp-00889b52-e874-42d4-b9f8-fa5432cdbd80',
        entityId: 'CNPJ',
        accountId: 'card-12345678901234567890123456789012345',
        creditCardId: 'card-12345678901234567890123456789012345',
        date: '2026-11-18',
        description: 'COMPRA CARTAO IMPORTAD',
        originalDescription: 'COMPRA CARTAO IMPORTAD',
        category: 'Serviços Digitai',
        account: 'RecargaPay · Visa Black',
        amountCents: 8990 as never,
        amount: 89.9,
        direction: 'EXPENSE',
        status: 'CONFIRMED',
        origin: 'IMPORT',
        operationType: 'CARTAO',
        importBatchId: 'imp-1234567890',
        idempotencyKey: 'key-1234567890123',
        purchaseDate: '2026-11-18',
        postingDate: '2026-11-19',
        billingCycleYm: '2026-11',
        billingClosingDate: '2026-11-24',
        billingDueDate: '2026-12-01',
        cardEntryKind: 'PURCHASE',
        import_hash: 'c'.repeat(64),
      },
      nowIso
    );
    assertMatchesRules('isValidTransaction', importedCardPurchase);
    expect(Object.keys(importedCardPurchase)).toHaveLength(27);
    expect(importedCardPurchase).toHaveProperty('cardEntryKind', 'PURCHASE');

    // Guard order: !('createdAt' in resource.data) must precede resource.data.createdAt comparison
    expect(rulesText).toMatch(
      /!\('createdAt' in resource\.data\)\s*\|\|\s*!\(resource\.data\.createdAt is string\)\s*\|\|\s*resource\.data\.createdAt\.size\(\) < 10\s*\|\|\s*request\.resource\.data\.createdAt == resource\.data\.createdAt/
    );

    const draftRulesText = readRootFile('DRAFT_firestore.rules');
    expect(draftRulesText).toBe(rulesText);
  });
});
