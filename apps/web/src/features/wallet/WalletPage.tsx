import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '../../components/Button'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { PageTitle } from '../../components/PageTitle'
import { Spinner } from '../../components/Spinner'
import { Toast } from '../../components/Toast'
import { userMessage } from '../../api/errors'
import { en } from '../../i18n/en'
import { formatMoney } from '../../lib/money'
import { useAuth } from '../auth/useAuth'
import { TopUpForm } from './TopUpForm'
import { TransactionList } from './TransactionList'
import { useWalletQuery, useWalletTransactionsQuery } from './queries'
import './WalletPage.css'

const strings = en.pages.wallet

export function WalletPage() {
  const { user } = useAuth()
  const walletQuery = useWalletQuery()
  const transactionsQuery = useWalletTransactionsQuery()
  const [topUpOpen, setTopUpOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const topUpButton = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)

  useEffect(() => {
    if (wasOpen.current && !topUpOpen && topUpButton.current) {
      topUpButton.current.focus()
    }
    wasOpen.current = topUpOpen
  }, [topUpOpen])

  const openTopUp = useCallback(() => {
    setNotice(null)
    setTopUpOpen(true)
  }, [])

  const closeTopUp = useCallback(() => {
    setTopUpOpen(false)
  }, [])

  const finishTopUp = useCallback(() => {
    setTopUpOpen(false)
    setNotice(strings.success)
  }, [])

  const wallet = walletQuery.data
  const currency = wallet?.currency ?? en.common.currency
  const transactions =
    transactionsQuery.data?.pages.flatMap((page) => page.data ?? []) ?? []
  const transactionsFailed =
    transactionsQuery.isError && !transactionsQuery.data

  return (
    <>
      <PageTitle
        title={strings.title}
        description={strings.description}
        actions={
          <Button
            ref={topUpButton}
            onClick={topUpOpen ? closeTopUp : openTopUp}
            aria-expanded={topUpOpen}
            aria-controls={topUpOpen ? 'wallet-topup' : undefined}
          >
            {strings.topUp}
          </Button>
        }
      />

      {notice ? (
        <div className="wallet__notice">
          <Toast
            tone="success"
            message={notice}
            onDismiss={() => setNotice(null)}
          />
        </div>
      ) : null}

      <section
        className="wallet-summary"
        aria-labelledby="wallet-balance-label"
      >
        {walletQuery.isPending ? (
          <div className="wallet-summary__loading">
            <Spinner size="sm" decorative />
            <p>{en.common.loading}…</p>
          </div>
        ) : walletQuery.isError && !wallet ? (
          <ErrorState
            message={userMessage(walletQuery.error)}
            onRetry={() => {
              void walletQuery.refetch()
            }}
          />
        ) : wallet ? (
          <dl className="wallet-summary__grid">
            <div>
              <dt className="wallet-summary__label" id="wallet-balance-label">
                {strings.available}
              </dt>
              <dd className="wallet-summary__amount money">
                {formatMoney(wallet.availableBalance ?? '0.00')}
                <span>{currency}</span>
              </dd>
            </div>
            <div>
              <dt className="wallet-summary__label">{strings.held}</dt>
              <dd className="wallet-summary__held money">
                {formatMoney(wallet.heldBalance ?? '0.00')}
                <span>{currency}</span>
              </dd>
            </div>
          </dl>
        ) : null}
      </section>

      {topUpOpen ? (
        <div id="wallet-topup">
          <TopUpForm
            role={user?.role}
            onCancel={closeTopUp}
            onSuccess={finishTopUp}
          />
        </div>
      ) : null}

      <section
        className="wallet-activity"
        aria-labelledby="wallet-activity-heading"
      >
        <h2 className="wallet-activity__heading" id="wallet-activity-heading">
          {strings.activityTitle}
        </h2>

        {transactionsQuery.isPending ? (
          <div className="wallet-activity__loading">
            <Spinner size="sm" decorative />
            <p>{en.common.loading}…</p>
          </div>
        ) : transactionsFailed ? (
          <ErrorState
            message={userMessage(transactionsQuery.error)}
            onRetry={() => {
              void transactionsQuery.refetch()
            }}
          />
        ) : transactions.length === 0 ? (
          <EmptyState
            title={strings.emptyTitle}
            description={strings.emptyDescription}
            action={
              topUpOpen ? undefined : (
                <Button variant="ghost" onClick={openTopUp}>
                  {strings.topUpTitle}
                </Button>
              )
            }
          />
        ) : (
          <>
            <TransactionList transactions={transactions} />

            {transactionsQuery.isFetchNextPageError ? (
              <div className="wallet-activity__more">
                <ErrorState
                  message={userMessage(transactionsQuery.error)}
                  onRetry={() => {
                    void transactionsQuery.fetchNextPage()
                  }}
                />
              </div>
            ) : null}

            {transactionsQuery.hasNextPage ? (
              <div className="wallet-activity__more">
                <Button
                  variant="ghost"
                  loading={transactionsQuery.isFetchingNextPage}
                  onClick={() => {
                    void transactionsQuery.fetchNextPage()
                  }}
                >
                  {transactionsQuery.isFetchingNextPage
                    ? strings.loadingMore
                    : strings.loadMore}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </section>
    </>
  )
}
