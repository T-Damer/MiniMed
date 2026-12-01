import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  consumeMedicationCatalogQuery,
  consumeMedicationProductContext,
  medicationProductFromHistory,
  openAtcGroup,
  openMedicationCatalogSearch,
  queueMedicationProductContext,
  rememberMedicationProduct,
} from '@/features/medications/medication-navigation';
import type { MedicationProduct } from '@/features/medications/medication-record';

const product: MedicationProduct = {
  sourceKind: 'esklp',
  registrationDocumentId: 'esklp.mnn.ibuprofen',
  grlsRegistrationDocumentId: 'drug.registry.nurofen',
  instructionDocumentId: 'drug.instruction.nurofen',
  mnnDocumentId: 'esklp.mnn.ibuprofen',
  linkedMnnDocumentId: null,
  smnnCode: 'SMNN-SUSPENSION',
  smnnCodes: ['SMNN-SUSPENSION'],
  klpCodes: ['KLP-NUROFEN'],
  registrationNumber: 'ЛП-NUROFEN',
  tradeName: 'Нурофен для детей',
  inn: 'Ибупрофен',
  shortDescription: null,
  supplementalDescription: null,
  registrationStatus: 'Действует',
  prescriptionStatus: null,
  holder: null,
  manufacturer: null,
  registrationDate: null,
  pharmacotherapeuticGroups: [],
  presentations: [
    {
      dosageForm: 'Суспензия для приёма внутрь',
      strength: '100 мг/5 мл',
      route: null,
      packages: [{ description: 'Флакон 100 мл', prescriptionStatus: 'Без рецепта' }],
    },
  ],
};

describe('medication product navigation context', () => {
  it('is consumed only by the exact primary document route', () => {
    expect(queueMedicationProductContext(product)).toBe('esklp.mnn.ibuprofen');
    expect(consumeMedicationProductContext('other.document')).toBeNull();
    expect(consumeMedicationProductContext('esklp.mnn.ibuprofen')).toBeNull();

    queueMedicationProductContext(product);
    expect(consumeMedicationProductContext('esklp.mnn.ibuprofen')).toBe(product);
    expect(consumeMedicationProductContext('esklp.mnn.ibuprofen')).toBeNull();
  });
});

describe('medication product restored from history state', () => {
  // A reload keeps history.state but drops the in-memory catalog handoff.
  const saved = JSON.parse(
    JSON.stringify({
      view: 'modules',
      medicationProduct: { documentId: 'esklp.mnn.ibuprofen', product },
    }),
  ) as unknown;

  it('returns the product saved for the same document entry', () => {
    expect(medicationProductFromHistory(saved, 'esklp.mnn.ibuprofen')).toEqual(product);
  });

  it('ignores a product saved for another document', () => {
    expect(medicationProductFromHistory(saved, 'esklp.mnn.paracetamol')).toBeNull();
  });

  it('rejects missing or malformed saved state', () => {
    expect(medicationProductFromHistory(null, 'esklp.mnn.ibuprofen')).toBeNull();
    expect(medicationProductFromHistory({ view: 'modules' }, 'esklp.mnn.ibuprofen')).toBeNull();
    const malformed = {
      medicationProduct: {
        documentId: 'esklp.mnn.ibuprofen',
        product: { ...product, presentations: [{ dosageForm: 1 }] },
      },
    };
    expect(medicationProductFromHistory(malformed, 'esklp.mnn.ibuprofen')).toBeNull();
  });
});

describe('selecting a trade name inside an open document', () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubWindow(initialState: unknown): { state: unknown } {
    const history = { state: initialState };
    vi.stubGlobal('window', {
      location: { href: 'https://example.test/#/d/x', hash: '' },
      history: {
        get state() {
          return history.state;
        },
        replaceState: (state: unknown) => {
          history.state = state;
        },
      },
    });
    return history;
  }

  it('saves the selection with the history entry, keeping other state', () => {
    const history = stubWindow({ view: 'modules' });
    rememberMedicationProduct('esklp.mnn.ibuprofen', product);
    expect(history.state).toEqual({
      view: 'modules',
      medicationProduct: { documentId: 'esklp.mnn.ibuprofen', product },
    });
    expect(medicationProductFromHistory(history.state, 'esklp.mnn.ibuprofen')).toEqual(product);
  });

  it('clears the selection when the substance card is chosen', () => {
    const history = stubWindow({ view: 'modules' });
    rememberMedicationProduct('esklp.mnn.ibuprofen', product);
    rememberMedicationProduct('esklp.mnn.ibuprofen', undefined);
    expect(medicationProductFromHistory(history.state, 'esklp.mnn.ibuprofen')).toBeNull();
  });
});

function stubNavigationWindow(initialHash = ''): { hash: string } {
  const location = {
    origin: 'https://example.test',
    pathname: '/MiniMed/app/',
    search: '',
    href: `https://example.test/MiniMed/app/${initialHash}`,
    hash: initialHash,
  };
  class FakeHashChangeEvent extends Event {
    readonly oldURL: string;
    readonly newURL: string;
    constructor(type: string, init?: { oldURL?: string; newURL?: string }) {
      super(type);
      this.oldURL = init?.oldURL ?? '';
      this.newURL = init?.newURL ?? '';
    }
  }
  vi.stubGlobal('HashChangeEvent', FakeHashChangeEvent);
  vi.stubGlobal('window', {
    location,
    history: {
      pushState: (_state: unknown, _title: string, url?: string | URL | null) => {
        if (typeof url === 'string') {
          const parsed = new URL(url, location.href);
          location.href = parsed.href;
          location.hash = parsed.hash;
        }
      },
    },
    dispatchEvent: () => true,
  });
  return location;
}

describe('medication catalog search from a link', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('opens the catalog and hands its query over once', () => {
    const location = stubNavigationWindow();
    openMedicationCatalogSearch('ноотропное средство');
    expect(location.hash).toBe('#/modules/documents/medications');
    expect(consumeMedicationCatalogQuery()).toBe('ноотропное средство');
    expect(consumeMedicationCatalogQuery()).toBe('');
  });
});

describe('opening the drugs of an ATC code', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('opens the group in the ATC tree', () => {
    const location = stubNavigationWindow();
    openAtcGroup('J05');
    expect(location.hash).toBe('#/modules/documents/medications/atc/J05');
    expect(consumeMedicationCatalogQuery()).toBe('');
  });

  it('opens the medication list filtered by a full code', () => {
    const location = stubNavigationWindow();
    openAtcGroup('J05AX13');
    expect(location.hash).toBe('#/modules/documents/medications');
    expect(consumeMedicationCatalogQuery()).toBe('J05AX13');
  });

  it('does nothing for a text that is no code', () => {
    const location = stubNavigationWindow('#/x');
    openAtcGroup('ВИЧ');
    expect(location.hash).toBe('#/x');
  });
});
