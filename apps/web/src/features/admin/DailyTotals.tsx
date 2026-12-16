import { useState } from 'react'
import { Card } from '../../components/Card'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { AmountDisplay } from '../../components/Financial'
import { SkeletonCard } from '../../components/Skeleton'
import { Table } from '../../components/Table'
import { requestIdOf, userMessage } from '../../api/errors'
import { en } from '../../i18n/en'
import { useDailyTotalsQuery } from './queries'

const strings = en.pages.admin.totals

function today(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function DailyTotals() {
  const [date, setDate] = useState(today)
  const query = useDailyTotalsQuery(date)
  const report = query.data

  return (
    <Card variant="elevated">
      <section aria-labelledby="admin-totals">
        <div className="admin-section__head admin-section__head--totals">
          <div>
            <h2 className="admin-heading" id="admin-totals">
              {strings.title}
            </h2>
            <p className="admin-note">{strings.description}</p>
          </div>
          <div className="admin-date">
            <Field
              label={strings.dateLabel}
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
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
        ) : report ? (
          <>
            <dl className="admin-totals">
              <div className="admin-stat">
                <dt>{strings.totalPayments}</dt>
                <dd className="admin-stat__num tabular">
                  {report.totalPayments ?? 0}
                </dd>
              </div>
              <div className="admin-stat">
                <dt>{strings.completed}</dt>
                <dd className="admin-stat__num admin-stat__num--success tabular">
                  {report.completedPayments ?? 0}
                </dd>
              </div>
              <div className="admin-stat">
                <dt>{strings.failed}</dt>
                <dd className="admin-stat__num admin-stat__num--error tabular">
                  {report.failedPayments ?? 0}
                </dd>
              </div>
              <div className="admin-stat">
                <dt>{strings.paymentAmount}</dt>
                <dd>
                  <AmountDisplay
                    value={report.totalPaymentAmount ?? '0.00'}
                    currency={report.currency}
                    size="lg"
                  />
                </dd>
              </div>
              <div className="admin-stat">
                <dt>{strings.fees}</dt>
                <dd>
                  <AmountDisplay
                    value={report.totalFees ?? '0.00'}
                    currency={report.currency}
                    size="lg"
                  />
                </dd>
              </div>
              <div className="admin-stat">
                <dt>{strings.commissions}</dt>
                <dd>
                  <AmountDisplay
                    value={report.totalCommissions ?? '0.00'}
                    currency={report.currency}
                    size="lg"
                  />
                </dd>
              </div>
            </dl>

            {(report.billerBreakdown ?? []).length > 0 ? (
              <div className="admin-table-wrap">
                <Table
                  ariaLabel="Daily totals by biller"
                  rows={report.billerBreakdown ?? []}
                  getRowKey={(row) => row.billerCode ?? 'unknown'}
                  columns={[
                    {
                      key: 'billerCode',
                      header: 'Biller',
                      render: (row) => (
                        <span className="mono">
                          {row.billerCode ?? strings.unknownBiller}
                        </span>
                      ),
                    },
                    {
                      key: 'volume',
                      header: 'Activity',
                      render: (row) => (
                        <span className="tabular">
                          {strings.breakdown(
                            row.payments ?? 0,
                            row.failures ?? 0,
                          )}
                        </span>
                      ),
                    },
                    {
                      key: 'fees',
                      header: strings.fees,
                      align: 'end',
                      numeric: true,
                      render: (row) => (
                        <AmountDisplay
                          value={row.fees ?? '0.00'}
                          currency={report.currency}
                        />
                      ),
                    },
                    {
                      key: 'commissions',
                      header: strings.commissions,
                      align: 'end',
                      numeric: true,
                      render: (row) => (
                        <AmountDisplay
                          value={row.commissions ?? '0.00'}
                          currency={report.currency}
                        />
                      ),
                    },
                  ]}
                />
              </div>
            ) : (
              <p className="admin-note admin-notice">{strings.empty}</p>
            )}
          </>
        ) : null}
      </section>
    </Card>
  )
}
