import { Logger, type ValidationError } from '@nestjs/common';
import {
  createGlobalValidationPipe,
  flattenValidationErrors,
} from './validation.pipe.js';

vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
describe('Global ValidationPipe', () => {
  it('enables whitelist and transform options', () => {
    const pipe = createGlobalValidationPipe() as unknown as {
      validatorOptions: { whitelist?: boolean };
      isTransformEnabled?: boolean;
    };

    expect(pipe.validatorOptions.whitelist).toBe(true);
    expect(pipe.isTransformEnabled).toBe(true);
  });

  it('flattens nested class-validator errors with dot-separated paths', () => {
    const errors: ValidationError[] = [
      {
        property: 'address',
        children: [
          {
            property: 'city',
            constraints: { isString: 'city must be a string' },
            children: [],
          },
        ],
      },
    ];

    expect(flattenValidationErrors(errors)).toEqual([
      { field: 'address.city', message: 'city must be a string' },
    ]);
  });
});
