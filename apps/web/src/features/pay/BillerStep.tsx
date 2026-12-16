import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { PayIcon } from '../../components/Icons'
import { SkeletonCard } from '../../components/Skeleton'
import { Spinner } from '../../components/Spinner'
import { requestIdOf, userMessage } from '../../api/errors'
import type { Biller, BillerService } from '../../api/types'
import { en } from '../../i18n/en'
import { formatServiceRange } from './format'

const strings = en.pages.pay

interface BillerStepProps {
  billers: Biller[] | undefined
  billersLoading: boolean
  billersError: unknown
  onRetryBillers: () => void
  billerCode: string
  onBiller: (code: string) => void
  services: BillerService[] | undefined
  servicesLoading: boolean
  servicesError: unknown
  onRetryServices: () => void
  serviceCode: string
  onService: (code: string) => void
  onContinue: () => void
}

export function BillerStep({
  billers,
  billersLoading,
  billersError,
  onRetryBillers,
  billerCode,
  onBiller,
  services,
  servicesLoading,
  servicesError,
  onRetryServices,
  serviceCode,
  onService,
  onContinue,
}: BillerStepProps) {
  if (billersLoading && !billers) {
    return (
      <div className="pay-skeletons">
        <SkeletonCard rows={2} />
        <SkeletonCard rows={2} />
      </div>
    )
  }

  if (billersError && !billers) {
    return (
      <ErrorState
        message={userMessage(billersError)}
        requestId={requestIdOf(billersError)}
        onRetry={onRetryBillers}
      />
    )
  }

  if (!billers || billers.length === 0) {
    return (
      <EmptyState
        icon={<PayIcon size={20} />}
        title={strings.noBillers}
        description={strings.noBillersDescription}
      />
    )
  }

  const activeBillers = billers.filter(
    (biller) => biller.isActive !== false && Boolean(biller.code),
  )

  if (activeBillers.length === 0) {
    return (
      <EmptyState
        icon={<PayIcon size={20} />}
        title={strings.noBillers}
        description={strings.noBillersDescription}
      />
    )
  }

  const activeServices = (services ?? []).filter(
    (service) => service.isActive !== false && Boolean(service.code),
  )

  return (
    <Card variant="elevated" className="pay-step">
      <section aria-labelledby="pay-biller-heading">
        <h2 className="pay-step__heading" id="pay-biller-heading">
          {strings.chooseBiller}
        </h2>

        <fieldset className="pay-choices">
          <legend className="sr-only">{strings.billerGroup}</legend>
          {activeBillers.map((biller) => {
            const code = biller.code ?? ''
            return (
              <label className="pay-choice" key={biller.id ?? code}>
                <input
                  type="radio"
                  name="biller"
                  checked={billerCode === code}
                  onChange={() => onBiller(code)}
                />
                <span className="pay-choice__text">
                  <span className="pay-choice__title">
                    {biller.name ?? code}
                  </span>
                  {biller.description ? (
                    <span className="pay-choice__hint">
                      {biller.description}
                    </span>
                  ) : null}
                </span>
              </label>
            )
          })}
        </fieldset>

        {billerCode ? (
          <div className="pay-step__section">
            <h2 className="pay-step__heading">{strings.chooseService}</h2>

            {servicesLoading ? (
              <div className="pay-loading">
                <Spinner size="sm" decorative />
                <p>{en.common.loading}…</p>
              </div>
            ) : servicesError && !services ? (
              <ErrorState
                message={userMessage(servicesError)}
                title={strings.loadServiceError}
                requestId={requestIdOf(servicesError)}
                onRetry={onRetryServices}
              />
            ) : activeServices.length === 0 ? (
              <p className="pay-note">{strings.noServices}</p>
            ) : (
              <fieldset className="pay-choices">
                <legend className="sr-only">{strings.serviceGroup}</legend>
                {activeServices.map((service) => {
                  const code = service.code ?? ''
                  const range = formatServiceRange(service)
                  const modeHint =
                    service.amountMode === 'open'
                      ? strings.openAmountModeHint
                      : strings.fixedAmountModeHint
                  const hint = [range, modeHint].filter(Boolean).join(' · ')
                  return (
                    <label className="pay-choice" key={service.id ?? code}>
                      <input
                        type="radio"
                        name="service"
                        checked={serviceCode === code}
                        onChange={() => onService(code)}
                      />
                      <span className="pay-choice__text">
                        <span className="pay-choice__title">
                          {service.name ?? code}
                        </span>
                        {hint ? (
                          <span className="pay-choice__hint tabular">
                            {hint}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  )
                })}
              </fieldset>
            )}
          </div>
        ) : null}

        <div className="pay-actions">
          <Button onClick={onContinue} disabled={!serviceCode}>
            {strings.continue}
          </Button>
        </div>
      </section>
    </Card>
  )
}
