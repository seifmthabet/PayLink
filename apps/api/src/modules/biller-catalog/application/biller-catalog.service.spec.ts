import {
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import { vi } from 'vitest';
import { BillerCatalogService } from './biller-catalog.service.js';
import type {
  Biller,
  BillerServiceWithFields,
  InputField,
} from './catalog.types.js';
import type { BillerCatalogRepositoryPort } from './ports/biller-catalog.repository.port.js';
import type { AuditPort } from '../../audit/index.js';
import type { CatalogTransactionPort } from './ports/catalog-transaction.port.js';

const biller: Biller = {
  id: 'biller-1',
  code: 'ELECTROCO',
  name: 'ElectroCo',
  description: '',
  protocol: 'REST_JSON',
  isActive: true,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

const service: BillerServiceWithFields = {
  id: 'service-1',
  billerId: 'biller-1',
  code: 'electricity',
  name: 'Electricity bill',
  category: 'ELECTRICITY',
  amountMode: 'fixed',
  minAmount: '5.00',
  maxAmount: '10000.00',
  isActive: true,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  inputFields: [],
};

const field: InputField = {
  id: 'field-1',
  serviceId: 'service-1',
  name: 'meterNumber',
  label: 'Meter number',
  type: 'string',
  validationRegex: '^\\d{8,12}$',
  minLength: null,
  maxLength: null,
  isRequired: true,
  isActive: true,
};

describe('BillerCatalogService', () => {
  const repository = {
    insertBiller: vi.fn(),
    updateBiller: vi.fn(),
    findServiceById: vi.fn(),
    insertService: vi.fn(),
    updateService: vi.fn(),
    insertInputField: vi.fn(),
    updateInputField: vi.fn(),
  };
  const audit = { record: vi.fn() };
  let catalog: BillerCatalogService;

  beforeEach(() => {
    vi.resetAllMocks();
    audit.record.mockResolvedValue(undefined);
    const transaction: CatalogTransactionPort = {
      run: (work) =>
        work({
          repository: repository as unknown as BillerCatalogRepositoryPort,
          audit: audit as unknown as AuditPort,
        }),
    };
    catalog = new BillerCatalogService(transaction);
  });

  describe('createBiller', () => {
    it('returns the new biller and audits who did it', async () => {
      repository.insertBiller.mockResolvedValue(biller);

      const result = await catalog.createBiller(
        { code: 'ELECTROCO', name: 'ElectroCo', protocol: 'REST_JSON' },
        'admin-1',
      );

      expect(result).toBe(biller);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'catalog.biller.created',
          entityType: 'biller',
          entityId: 'biller-1',
          actorId: 'admin-1',
        }),
      );
    });

    it('does not audit when the insert fails', async () => {
      repository.insertBiller.mockRejectedValue(new Error('duplicate'));

      await expect(
        catalog.createBiller(
          { code: 'ELECTROCO', name: 'ElectroCo', protocol: 'REST_JSON' },
          null,
        ),
      ).rejects.toThrow('duplicate');
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('updateBiller', () => {
    it('throws NotFound and does not audit when the biller does not exist', async () => {
      repository.updateBiller.mockResolvedValue(null);

      await expect(
        catalog.updateBiller('missing', { name: 'New' }, null),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('audits the changed fields', async () => {
      repository.updateBiller.mockResolvedValue({ ...biller, name: 'New' });

      await catalog.updateBiller('biller-1', { name: 'New' }, null);

      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'catalog.biller.updated',
          details: { name: 'New' },
        }),
      );
    });
  });

  describe('disableBiller', () => {
    it('sets isActive to false (never deletes) and audits it', async () => {
      repository.updateBiller.mockResolvedValue({ ...biller, isActive: false });

      const result = await catalog.disableBiller('biller-1', 'admin-1');

      expect(repository.updateBiller).toHaveBeenCalledWith('biller-1', {
        isActive: false,
      });
      expect(result.isActive).toBe(false);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'catalog.biller.disabled' }),
      );
    });

    it('throws NotFound for an unknown biller', async () => {
      repository.updateBiller.mockResolvedValue(null);

      await expect(
        catalog.disableBiller('missing', null),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
    });
  });

  describe('addService', () => {
    const input = {
      code: 'electricity',
      name: 'Electricity bill',
      category: 'ELECTRICITY' as const,
      minAmount: '5.00',
      maxAmount: '10000.00',
      inputFields: [],
    };

    it('throws NotFound when the biller does not exist', async () => {
      repository.insertService.mockResolvedValue(null);

      await expect(
        catalog.addService('missing', input, null),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('returns the service and audits it with the parent biller id', async () => {
      repository.insertService.mockResolvedValue(service);

      const result = await catalog.addService('biller-1', input, null);

      expect(result).toBe(service);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'catalog.service.created',
          entityId: 'service-1',
          details: expect.objectContaining({ billerId: 'biller-1' }),
        }),
      );
    });
  });

  describe('updateService', () => {
    it('throws NotFound for an unknown service', async () => {
      repository.findServiceById.mockResolvedValue(null);

      await expect(
        catalog.updateService('missing', { isActive: false }, null),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('audits a disable', async () => {
      repository.findServiceById.mockResolvedValue(service);
      repository.updateService.mockResolvedValue({
        ...service,
        isActive: false,
      });

      await catalog.updateService('service-1', { isActive: false }, null);

      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'catalog.service.updated',
          details: { isActive: false },
        }),
      );
    });

    it('rejects a partial amount change that breaks the stored range', async () => {
      repository.findServiceById.mockResolvedValue(service);

      await expect(
        catalog.updateService('service-1', { minAmount: '20000' }, null),
      ).rejects.toBeInstanceOf(DomainValidationError);
      expect(repository.updateService).not.toHaveBeenCalled();
    });
  });

  describe('input fields', () => {
    it('throws NotFound when adding to an unknown service', async () => {
      repository.insertInputField.mockResolvedValue(null);

      await expect(
        catalog.addInputField(
          'missing',
          {
            name: 'meterNumber',
            label: 'Meter number',
            validationRegex: '^\\d+$',
            isRequired: true,
          },
          null,
        ),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
    });

    it('audits an edit', async () => {
      repository.updateInputField.mockResolvedValue({
        ...field,
        isActive: false,
      });

      await catalog.updateInputField('field-1', { isActive: false }, null);

      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'catalog.input_field.updated',
          entityId: 'field-1',
        }),
      );
    });

    it('throws NotFound when editing an unknown field', async () => {
      repository.updateInputField.mockResolvedValue(null);

      await expect(
        catalog.updateInputField('missing', { label: 'x' }, null),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
    });
  });
});
