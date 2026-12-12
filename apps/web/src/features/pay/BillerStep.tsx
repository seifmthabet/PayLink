import { Button } from '../../components/Button'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { Spinner } from '../../components/Spinner'
import { userMessage } from '../../api/errors'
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
      <div className="pay-loading">
        <Spinner />
        <p>{en.common.loading}…</p>
      </div>
    )
  }

  if (billersError && !billers) {
    return (
      <ErrorState
        message={userMessage(billersError)}
        onRetry={onRetryBillers}
      />
    )
  }

  if (!billers || billers.length === 0) {
    return (
      <EmptyState
        title={strings.noBillers}
        description={strings.noBillersDescription}
      />
    )
  }

  const activeServices = (services ?? []).filter(
    (service) => service.isActive !== false,
  )

  return (
    <section className="pay-step" aria-labelledby="pay-biller-heading">
      <h2 className="pay-step__heading" id="pay-biller-heading">
        {strings.chooseBiller}
      </h2>

      <fieldset className="pay-choices">
        <legend className="sr-only">{strings.billerGroup}</legend>
        {billers.map((biller) => (
          <label className="pay-choice" key={biller.code}>
            <input
              type="radio"
              name="biller"
              checked={billerCode === biller.code}
              onChange={() => onBiller(biller.code ?? '')}
            />
            <span className="pay-choice__text">
              <span className="pay-choice__title">{biller.name}</span>
              {biller.description ? (
                <span className="pay-choice__hint">{biller.description}</span>
              ) : null}
            </span>
          </label>
        ))}
      </fieldset>

      {billerCode ? (
        <div className="pay-step__section">
          <h2 className="pay-step__heading">{strings.chooseService}</h2>

          {servicesLoading ? (
            <div className="pay-loading">
              <Spinner />
              <p>{en.common.loading}…</p>
            </div>
          ) : servicesError && !services ? (
            <ErrorState
              message={userMessage(servicesError)}
              title={strings.loadServiceError}
              onRetry={onRetryServices}
            />
          ) : activeServices.length === 0 ? (
            <p className="pay-note">{strings.noServices}</p>
          ) : (
            <fieldset className="pay-choices">
              <legend className="sr-only">{strings.serviceGroup}</legend>
              {activeServices.map((service) => {
                const range = formatServiceRange(service)
                return (
                  <label
                    className="pay-choice"
                    key={service.id ?? service.code}
                  >
                    <input
                      type="radio"
                      name="service"
                      checked={serviceCode === service.code}
                      onChange={() => onService(service.code ?? '')}
                    />
                    <span className="pay-choice__text">
                      <span className="pay-choice__title">
                        {service.name}
                      </span>
                      {range ? (
                        <span className="pay-choice__hint">{range}</span>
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
  )
}
