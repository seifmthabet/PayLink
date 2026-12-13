import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { Spinner } from '../../components/Spinner'
import { Tag } from '../../components/Tag'
import { userMessage } from '../../api/errors'
import type { FeeRule } from '../../api/types'
import { en } from '../../i18n/en'
import { formatEgp, isValidAmount } from '../../lib/money'
import { rateFromInput, updateFeeRule } from './api'
import { useFeeRulesQuery } from './queries'

const strings = en.pages.admin.fees

const RATE_PATTERN = /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/

export function FeeRules() {
  const query = useFeeRulesQuery()

  return (
    <section className="admin-section" aria-labelledby="admin-fees">
      <h2 className="admin-heading" id="admin-fees">
        {strings.title}
      </h2>
      <p className="admin-note">{strings.description}</p>

      {query.isPending ? (
        <div className="admin-loading">
          <Spinner size="sm" decorative />
          <p>{en.common.loading}…</p>
        </div>
      ) : query.isError ? (
        <ErrorState
          message={userMessage(query.error)}
          onRetry={() => {
            void query.refetch()
          }}
        />
      ) : (query.data ?? []).length === 0 ? (
        <p className="admin-note">{strings.empty}</p>
      ) : (
        <div className="admin-rules">
          {(query.data ?? []).map((rule) => (
            <FeeRuleForm key={rule.id ?? `${rule.billerCode}-${rule.serviceCode}`} rule={rule} />
          ))}
        </div>
      )}
    </section>
  )
}

function FeeRuleForm({ rule }: { rule: FeeRule }) {
  const [fixedAmount, setFixedAmount] = useState(rule.fixedAmount ?? '')
  const [minimumFee, setMinimumFee] = useState(rule.minimumFee ?? '')
  const [percentage, setPercentage] = useState(
    rule.percentage === undefined ? '' : String(rule.percentage),
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState(false)

  const mutation = useMutation({
    mutationFn: (next: FeeRule) => updateFeeRule(rule.id ?? '', next),
    onSuccess: () => setSaved(true),
  })

  const code = `${rule.billerCode ?? ''} ${rule.serviceCode ?? ''}`.trim()
  const editable = rule.type === 'fixed' || rule.type === 'percentage'

  const changeMoney = (
    setter: (value: string) => void,
    field: string,
    value: string,
  ) => {
    setter(value)
    setSaved(false)
    setErrors((current) => ({ ...current, [field]: '' }))
  }

  const save = () => {
    setSaved(false)
    const nextErrors: Record<string, string> = {}

    if (rule.type === 'fixed') {
      if (!isValidAmount(fixedAmount.trim())) {
        nextErrors.fixedAmount = strings.invalidMoney
      }
    } else if (rule.type === 'percentage') {
      if (!RATE_PATTERN.test(percentage.trim())) {
        nextErrors.percentage = strings.invalidPercentage
      }
      if (!isValidAmount(minimumFee.trim())) {
        nextErrors.minimumFee = strings.invalidMoney
      }
    }

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    mutation.mutate({
      ...rule,
      type: rule.type,
      ...(rule.type === 'fixed'
        ? { fixedAmount: fixedAmount.trim() }
        : {
            percentage: rateFromInput(percentage.trim()),
            minimumFee: minimumFee.trim(),
          }),
    })
  }

  return (
    <article className="admin-rule">
      <div className="admin-rule__head">
        <div>
          <h3 className="admin-subheading">{code || strings.unnamedRule}</h3>
          <p className="admin-row__meta">{strings.ruleId(rule.id ?? '')}</p>
        </div>
        <Tag tone="blue">{strings.types[rule.type ?? 'fixed']}</Tag>
      </div>

      {editable ? (
        <form
          className="admin-form"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          {rule.type === 'fixed' ? (
            <Field
              label={`${strings.fixedFee} (${code})`}
              value={fixedAmount}
              error={errors.fixedAmount}
              inputMode="decimal"
              onChange={(event) =>
                changeMoney(setFixedAmount, 'fixedAmount', event.target.value)
              }
            />
          ) : (
            <>
              <Field
                label={`${strings.percentage} (${code})`}
                hint={strings.percentageHint}
                value={percentage}
                error={errors.percentage}
                inputMode="decimal"
                onChange={(event) =>
                  changeMoney(setPercentage, 'percentage', event.target.value)
                }
              />
              <Field
                label={`${strings.minimumFee} (${code})`}
                value={minimumFee}
                error={errors.minimumFee}
                inputMode="decimal"
                onChange={(event) =>
                  changeMoney(setMinimumFee, 'minimumFee', event.target.value)
                }
              />
            </>
          )}

          <div className="admin-rule__actions">
            <Button type="submit" loading={mutation.isPending}>
              {strings.save}
            </Button>
            {saved ? (
              <span className="admin-saved" role="status">
                {strings.saved}
              </span>
            ) : null}
            {mutation.isError ? (
              <span className="admin-error" role="alert">
                {userMessage(mutation.error)}
              </span>
            ) : null}
          </div>
        </form>
      ) : (
        <div>
          {(rule.tiers ?? []).length === 0 ? (
            <p className="admin-note">{strings.noTiers}</p>
          ) : (
            <ul className="admin-tiers">
              {(rule.tiers ?? []).map((tier, index) => (
                <li key={`${tier.upTo ?? 'limit'}-${index}`}>
                  <span>
                    {tier.upTo
                      ? strings.upTo(formatEgp(tier.upTo))
                      : strings.noLimit}
                  </span>
                  <span className="money">{formatEgp(tier.fee ?? '0.00')}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="admin-note">{strings.tieredReadOnly}</p>
        </div>
      )}
    </article>
  )
}
