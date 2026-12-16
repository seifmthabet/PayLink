import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { AmountDisplay } from '../../components/Financial'
import { CheckCircleIcon } from '../../components/Icons'
import { SkeletonCard } from '../../components/Skeleton'
import { Tag } from '../../components/Tag'
import { requestIdOf, userMessage } from '../../api/errors'
import type { FeeRule } from '../../api/types'
import { en } from '../../i18n/en'
import { formatEgp, isValidAmount } from '../../lib/money'
import { rateFromInput, updateFeeRule } from './api'
import { adminKeys, useFeeRulesQuery } from './queries'

const strings = en.pages.admin.fees

const PERCENTAGE_PATTERN = /^(?:100(?:\.0{1,4})?|\d{1,2}(?:\.\d{1,4})?)$/

export function FeeRules() {
  const query = useFeeRulesQuery()

  return (
    <Card variant="elevated">
      <section aria-labelledby="admin-fees">
        <div className="admin-section__head">
          <div>
            <h2 className="admin-heading" id="admin-fees">
              {strings.title}
            </h2>
            <p className="admin-note">{strings.description}</p>
          </div>
        </div>

        {query.isPending ? (
          <div className="admin-loading">
            <SkeletonCard rows={3} />
          </div>
        ) : query.isError ? (
          <div className="admin-notice">
            <ErrorState
              message={userMessage(query.error)}
              requestId={requestIdOf(query.error)}
              onRetry={() => {
                void query.refetch()
              }}
            />
          </div>
        ) : (query.data ?? []).length === 0 ? (
          <p className="admin-note admin-notice">{strings.empty}</p>
        ) : (
          <div className="admin-rules">
            {(query.data ?? []).map((rule) => (
              <FeeRuleForm
                key={rule.id ?? `${rule.billerCode}-${rule.serviceCode}`}
                rule={rule}
              />
            ))}
          </div>
        )}
      </section>
    </Card>
  )
}

function FeeRuleForm({ rule }: { rule: FeeRule }) {
  const queryClient = useQueryClient()
  const [fixedAmount, setFixedAmount] = useState(rule.fixedAmount ?? '')
  const [minimumFee, setMinimumFee] = useState(rule.minimumFee ?? '')
  const [percentage, setPercentage] = useState(
    rule.percentage === undefined || rule.percentage === null
      ? ''
      : String(rule.percentage),
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState(false)

  const mutation = useMutation({
    mutationFn: (next: FeeRule) => updateFeeRule(rule.id ?? '', next),
    onSuccess: (updated) => {
      queryClient.setQueryData<FeeRule[]>(
        adminKeys.feeRules,
        (current) =>
          current?.map((entry) =>
            entry.id === updated.id ? updated : entry,
          ) ?? [updated],
      )
      setFixedAmount(updated.fixedAmount ?? '')
      setMinimumFee(updated.minimumFee ?? '')
      setPercentage(
        updated.percentage === undefined || updated.percentage === null
          ? ''
          : String(updated.percentage),
      )
      setSaved(true)
    },
  })
  const saveRequestId = requestIdOf(mutation.error)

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
      if (!PERCENTAGE_PATTERN.test(percentage.trim())) {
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
    <article className="admin-rule card card--action card--pad-md">
      <div className="admin-rule__head">
        <div>
          <h3 className="admin-subheading">{code || strings.unnamedRule}</h3>
          <p className="admin-row__meta mono-sm">
            {strings.ruleId(rule.id ?? '')}
          </p>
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
            <Button type="submit" size="sm" loading={mutation.isPending}>
              {strings.save}
            </Button>
            {saved ? (
              <span className="admin-saved" role="status">
                <CheckCircleIcon size={14} />
                <span>{strings.saved}</span>
              </span>
            ) : null}
            {mutation.isError ? (
              <span className="admin-error" role="alert">
                {userMessage(mutation.error)}
                {saveRequestId
                  ? ` (${en.errors.requestIdLabel}: ${saveRequestId})`
                  : ''}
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
                  <AmountDisplay value={tier.fee ?? '0.00'} />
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
