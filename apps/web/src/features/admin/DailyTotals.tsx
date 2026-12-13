import { useState } from 'react'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { Spinner } from '../../components/Spinner'
import { userMessage } from '../../api/errors'
import { en } from '../../i18n/en'
import { formatEgp } from '../../lib/money'
import { useDailyTotalsQuery } from './queries'

const strings = en.pages.admin.totals

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

export function DailyTotals() {
  const [date, setDate] = useState(today)
  const query = useDailyTotalsQuery(date)
  const report = query.data

  return (
    <section className="admin-section" aria-labelledby="admin-totals">
      <h2 className="admin-heading" id="admin-totals">
        {strings.title}
      </h2>
      <p className="admin-note">{strings.description}</p>

      <div className="admin-date">
        <Field
          label={strings.dateLabel}
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </div>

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
      ) : report ? (
        <>
          <dl className="admin-totals">
            <div>
              <dt>{strings.totalPayments}</dt>
              <dd className="money">{report.totalPayments ?? 0}</dd>
            </div>
            <div>
              <dt>{strings.completed}</dt>
              <dd className="money">{report.completedPayments ?? 0}</dd>
            </div>
            <div>
              <dt>{strings.failed}</dt>
              <dd className="money">{report.failedPayments ?? 0}</dd>
            </div>
            <div>
              <dt>{strings.paymentAmount}</dt>
              <dd className="money">
                {formatEgp(report.totalPaymentAmount ?? '0.00')}
              </dd>
            </div>
            <div>
              <dt>{strings.fees}</dt>
              <dd className="money">{formatEgp(report.totalFees ?? '0.00')}</dd>
            </div>
            <div>
              <dt>{strings.commissions}</dt>
              <dd className="money">
                {formatEgp(report.totalCommissions ?? '0.00')}
              </dd>
            </div>
          </dl>

          {(report.billerBreakdown ?? []).length > 0 ? (
            <ul className="admin-rows">
              {(report.billerBreakdown ?? []).map((row) => (
                <li className="admin-row" key={row.billerCode ?? 'unknown'}>
                  <span className="admin-row__main">
                    <span>{row.billerCode ?? strings.unknownBiller}</span>
                    <span className="admin-row__meta">
                      {strings.breakdown(
                        row.payments ?? 0,
                        row.failures ?? 0,
                      )}
                    </span>
                  </span>
                  <span className="admin-row__side">
                    <span className="money">{formatEgp(row.fees ?? '0.00')}</span>
                    <span className="admin-row__meta">
                      {strings.feeLabel}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="admin-note">{strings.empty}</p>
          )}
        </>
      ) : null}
    </section>
  )
}
