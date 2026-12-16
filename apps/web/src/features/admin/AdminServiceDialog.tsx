import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Dialog } from '../../components/Dialog'
import { Field } from '../../components/Field'
import { StatusBanner } from '../../components/Financial'
import { fieldErrorsMap, requestIdOf, userMessage } from '../../api/errors'
import type { AmountMode, BillerService, InputField } from '../../api/types'
import { en } from '../../i18n/en'
import { compareMoney, isValidAmount, normalize } from '../../lib/money'
import { createBillerService, updateBillerService } from './api'
import { adminKeys } from './queries'

const strings = en.pages.admin.billers

interface InputFieldDraft {
  keyId: string
  name: string
  label: string
  type: 'string' | 'number'
  required: boolean
  minLength: string
  maxLength: string
  pattern: string
}

function draftFromField(field: InputField, index: number): InputFieldDraft {
  return {
    keyId: `field-${index}-${field.name}`,
    name: field.name ?? '',
    label: field.label ?? '',
    type: field.type === 'number' ? 'number' : 'string',
    required: Boolean(field.required),
    minLength:
      field.validation?.minLength !== undefined
        ? String(field.validation.minLength)
        : '',
    maxLength:
      field.validation?.maxLength !== undefined
        ? String(field.validation.maxLength)
        : '',
    pattern: field.validation?.pattern ?? '',
  }
}

function emptyFieldDraft(counter: number): InputFieldDraft {
  return {
    keyId: `new-field-${counter}`,
    name: '',
    label: '',
    type: 'string',
    required: true,
    minLength: '',
    maxLength: '',
    pattern: '',
  }
}

interface AdminServiceDialogProps {
  open: boolean
  billerId: string
  service: BillerService | null
  onClose: () => void
  onSaved: (message: string) => void
}

export function AdminServiceDialog({
  open,
  billerId,
  service,
  onClose,
  onSaved,
}: AdminServiceDialogProps) {
  const queryClient = useQueryClient()
  const isEditing = Boolean(service?.id)

  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [minAmount, setMinAmount] = useState('10.00')
  const [maxAmount, setMaxAmount] = useState('5000.00')
  const [amountMode, setAmountMode] = useState<AmountMode>('fixed')
  const [isActive, setIsActive] = useState(true)
  const [fields, setFields] = useState<InputFieldDraft[]>([])
  const [fieldCounter, setFieldCounter] = useState(0)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [apiError, setApiError] = useState<unknown>(null)

  useEffect(() => {
    if (!open) return
    setCode(service?.code ?? '')
    setName(service?.name ?? '')
    setMinAmount(service?.minAmount ?? '10.00')
    setMaxAmount(service?.maxAmount ?? '5000.00')
    setAmountMode(service?.amountMode === 'open' ? 'open' : 'fixed')
    setIsActive(service?.isActive !== false)
    setFields((service?.inputFields ?? []).map(draftFromField))
    setFieldCounter((service?.inputFields ?? []).length + 1)
    setErrors({})
    setApiError(null)
  }, [open, service])

  const mutation = useMutation({
    mutationFn: (payload: {
      inputFields: InputField[]
      minAmount: string
      maxAmount: string
    }) => {
      if (isEditing && service?.id) {
        return updateBillerService(service.id, {
          name: name.trim(),
          minAmount: payload.minAmount,
          maxAmount: payload.maxAmount,
          amountMode,
          inputFields: payload.inputFields,
          isActive,
        })
      }
      return createBillerService(billerId, {
        code: code.trim(),
        name: name.trim(),
        minAmount: payload.minAmount,
        maxAmount: payload.maxAmount,
        amountMode,
        inputFields: payload.inputFields,
        isActive,
      })
    },
    onSuccess: async (saved) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: adminKeys.billerDetail(billerId),
        }),
        queryClient.invalidateQueries({ queryKey: adminKeys.billers }),
      ])
      const label = saved.name ?? saved.code ?? name.trim()
      onSaved(
        isEditing
          ? strings.serviceUpdatedToast(label)
          : strings.serviceCreatedToast(label),
      )
    },
    onError: (error) => {
      const serverFields = fieldErrorsMap(error)
      if (Object.keys(serverFields).length > 0) {
        setErrors((prev) => ({ ...prev, ...serverFields }))
      }
      setApiError(error)
    },
  })

  const updateFieldDraft = (
    keyId: string,
    patch: Partial<InputFieldDraft>,
  ) => {
    setFields((current) =>
      current.map((entry) =>
        entry.keyId === keyId ? { ...entry, ...patch } : entry,
      ),
    )
    setErrors((prev) => ({ ...prev, fields: '' }))
  }

  const addFieldDraft = () => {
    const nextCounter = fieldCounter + 1
    setFieldCounter(nextCounter)
    setFields((current) => [...current, emptyFieldDraft(nextCounter)])
    setErrors((prev) => ({ ...prev, fields: '' }))
  }

  const removeFieldDraft = (keyId: string) => {
    setFields((current) => current.filter((entry) => entry.keyId !== keyId))
    setErrors((prev) => ({ ...prev, fields: '' }))
  }

  const handleSave = () => {
    if (mutation.isPending) return
    setApiError(null)
    const nextErrors: Record<string, string> = {}

    if (!isEditing && !code.trim()) {
      nextErrors.code = strings.serviceCodeError
    }
    if (!name.trim()) {
      nextErrors.name = strings.serviceNameError
    }

    const trimmedMin = minAmount.trim()
    const trimmedMax = maxAmount.trim()
    if (!isValidAmount(trimmedMin)) {
      nextErrors.minAmount = en.pages.admin.fees.invalidMoney
    }
    if (!isValidAmount(trimmedMax)) {
      nextErrors.maxAmount = en.pages.admin.fees.invalidMoney
    }
    if (
      isValidAmount(trimmedMin) &&
      isValidAmount(trimmedMax) &&
      compareMoney(trimmedMax, trimmedMin) < 0
    ) {
      nextErrors.maxAmount = strings.amountOrderError
    }

    const parsedFields: InputField[] = []
    for (const draft of fields) {
      const key = draft.name.trim()
      if (!key) {
        nextErrors.fields = strings.fieldKeyError
        break
      }

      const minLen = draft.minLength.trim()
        ? Number.parseInt(draft.minLength.trim(), 10)
        : undefined
      const maxLen = draft.maxLength.trim()
        ? Number.parseInt(draft.maxLength.trim(), 10)
        : undefined

      if (minLen !== undefined && maxLen !== undefined && maxLen < minLen) {
        nextErrors.fields = strings.fieldLengthOrderError
        break
      }

      const pattern = draft.pattern.trim()
      if (pattern) {
        try {
          new RegExp(pattern)
        } catch {
          nextErrors.fields = strings.fieldPatternError
          break
        }
      }

      const validation: InputField['validation'] = {
        ...(minLen !== undefined && Number.isFinite(minLen) && minLen >= 0
          ? { minLength: minLen }
          : {}),
        ...(maxLen !== undefined && Number.isFinite(maxLen) && maxLen >= 0
          ? { maxLength: maxLen }
          : {}),
        ...(pattern ? { pattern } : {}),
      }

      parsedFields.push({
        name: key,
        ...(draft.label.trim() ? { label: draft.label.trim() } : {}),
        type: draft.type,
        required: draft.required,
        ...(Object.keys(validation).length > 0 ? { validation } : {}),
      })
    }

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    mutation.mutate({
      minAmount: normalize(trimmedMin),
      maxAmount: normalize(trimmedMax),
      inputFields: parsedFields,
    })
  }

  const errorRequestId = apiError ? requestIdOf(apiError) : ''

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!mutation.isPending) onClose()
      }}
      title={isEditing ? strings.serviceDialogEdit : strings.serviceDialogCreate}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            {en.common.cancel}
          </Button>
          <Button loading={mutation.isPending} onClick={handleSave}>
            {mutation.isPending ? strings.savingService : strings.saveService}
          </Button>
        </>
      }
    >
      <div className="admin-form">
        <div className="admin-form-grid">
          {!isEditing ? (
            <Field
              label={strings.serviceCodeLabel}
              value={code}
              error={errors.code}
              onChange={(event) => {
                setCode(event.target.value)
                setErrors((prev) => ({ ...prev, code: '' }))
              }}
              placeholder="prepaid"
            />
          ) : null}

          <Field
            label={strings.serviceNameLabel}
            value={name}
            error={errors.name}
            onChange={(event) => {
              setName(event.target.value)
              setErrors((prev) => ({ ...prev, name: '' }))
            }}
            placeholder="Prepaid meter"
          />

          <div className="field">
            <label className="field__label" htmlFor="service-amount-mode">
              {strings.amountModeLabel}
            </label>
            <select
              id="service-amount-mode"
              className="field__input"
              value={amountMode}
              onChange={(event) =>
                setAmountMode(event.target.value as AmountMode)
              }
            >
              <option value="fixed">{strings.amountModes.fixed}</option>
              <option value="open">{strings.amountModes.open}</option>
            </select>
          </div>

          <Field
            label={strings.minAmountLabel}
            value={minAmount}
            error={errors.minAmount}
            inputMode="decimal"
            onChange={(event) => {
              setMinAmount(event.target.value)
              setErrors((prev) => ({ ...prev, minAmount: '' }))
            }}
          />

          <Field
            label={strings.maxAmountLabel}
            value={maxAmount}
            error={errors.maxAmount}
            inputMode="decimal"
            onChange={(event) => {
              setMaxAmount(event.target.value)
              setErrors((prev) => ({ ...prev, maxAmount: '' }))
            }}
          />
        </div>

        <label className="admin-checkbox">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
          />
          <span>{strings.serviceActiveLabel}</span>
        </label>

        <div className="admin-field-list">
          <div className="admin-field-card__head">
            <h3 className="admin-subheading">{strings.inputFieldsHeading}</h3>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={addFieldDraft}
            >
              {strings.addInputField}
            </Button>
          </div>

          {fields.length === 0 ? (
            <p className="admin-note">{strings.noInputFields}</p>
          ) : (
            fields.map((draft, index) => (
              <div className="admin-field-card" key={draft.keyId}>
                <div className="admin-field-card__head">
                  <span className="admin-row__meta mono">
                    {`#${index + 1}`}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => removeFieldDraft(draft.keyId)}
                  >
                    {strings.removeInputField}
                  </Button>
                </div>

                <div className="admin-form-grid">
                  <Field
                    label={strings.fieldNameLabel}
                    value={draft.name}
                    placeholder="meterNumber"
                    onChange={(event) =>
                      updateFieldDraft(draft.keyId, {
                        name: event.target.value,
                      })
                    }
                  />
                  <Field
                    label={strings.fieldLabelLabel}
                    value={draft.label}
                    placeholder="Meter number"
                    onChange={(event) =>
                      updateFieldDraft(draft.keyId, {
                        label: event.target.value,
                      })
                    }
                  />
                  <div className="field">
                    <label
                      className="field__label"
                      htmlFor={`field-type-${draft.keyId}`}
                    >
                      {strings.fieldTypeLabel}
                    </label>
                    <select
                      id={`field-type-${draft.keyId}`}
                      className="field__input"
                      value={draft.type}
                      onChange={(event) =>
                        updateFieldDraft(draft.keyId, {
                          type: event.target.value as 'string' | 'number',
                        })
                      }
                    >
                      <option value="string">{strings.fieldTypeString}</option>
                      <option value="number">{strings.fieldTypeNumber}</option>
                    </select>
                  </div>
                  <Field
                    label={strings.fieldMinLenLabel}
                    value={draft.minLength}
                    type="number"
                    min={0}
                    onChange={(event) =>
                      updateFieldDraft(draft.keyId, {
                        minLength: event.target.value,
                      })
                    }
                  />
                  <Field
                    label={strings.fieldMaxLenLabel}
                    value={draft.maxLength}
                    type="number"
                    min={0}
                    onChange={(event) =>
                      updateFieldDraft(draft.keyId, {
                        maxLength: event.target.value,
                      })
                    }
                  />
                  <Field
                    label={strings.fieldPatternLabel}
                    value={draft.pattern}
                    placeholder="^\d+$"
                    onChange={(event) =>
                      updateFieldDraft(draft.keyId, {
                        pattern: event.target.value,
                      })
                    }
                  />
                </div>

                <label className="admin-checkbox">
                  <input
                    type="checkbox"
                    checked={draft.required}
                    onChange={(event) =>
                      updateFieldDraft(draft.keyId, {
                        required: event.target.checked,
                      })
                    }
                  />
                  <span>{strings.fieldRequiredLabel}</span>
                </label>
              </div>
            ))
          )}

          {errors.fields ? (
            <p className="field__error" role="alert">
              {errors.fields}
            </p>
          ) : null}
        </div>

        {apiError ? (
          <StatusBanner
            tone="error"
            role="alert"
            title={userMessage(apiError)}
            description={
              errorRequestId
                ? `${en.errors.requestIdLabel}: ${errorRequestId}`
                : undefined
            }
          />
        ) : null}
      </div>
    </Dialog>
  )
}
