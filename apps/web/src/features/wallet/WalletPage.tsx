import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { AmountDisplay, ReferenceId, StatusBanner } from '../../components/Financial'
import { PayIcon, PlusIcon, WalletIcon } from '../../components/Icons'
import { PageTitle } from '../../components/PageTitle'
import { Pagination } from '../../components/Pagination'
import { SkeletonCard } from '../../components/Skeleton'
import { Spinner } from '../../components/Spinner'
import { Toast } from '../../components/Toast'
import { userMessage } from '../../api/errors'
import { en } from '../../i18n/en'
import { compareMoney } from '../../lib/money'
import { useAuth } from '../auth/useAuth'
import { TopUpForm } from './TopUpForm'
import { TransactionList } from './TransactionList'
import { useWalletQuery, useWalletTransactionsQuery } from './queries'
import './WalletPage.css'

const strings = en.pages.wallet

function CustomerTopUpInfo({
  accountId,
  onClose,
}: {
  accountId?: string
  onClose: () => void
}) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <Card variant="action" className="wallet-topup-card">
      <div className="wallet-form__intro">
        <h2 className="wallet-form__heading" id="wallet-topup-heading">
          {strings.customerTopUpTitle}
        </h2>
        <p className="wallet-form__description">
          {strings.customerTopUpDescription}
        </p>
      </div>

      {accountId ? (
        <div className="wallet-account-box">
          <span className="wallet-account-box__label">
            {strings.yourAccountId}
          </span>
          <ReferenceId
            value={accountId}
            copyable
            copyLabel={strings.copyAccountId}
            copiedLabel={strings.copiedAccountId}
          />
        </div>
      ) : null}

      <div className="wallet-form__actions">
        <Button variant="secondary" onClick={onClose}>
          {strings.close}
        </Button>
      </div>
    </Card>
  )
}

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
  const available = wallet?.availableBalance ?? '0.00'
  const held = wallet?.heldBalance ?? '0.00'
  const total = wallet?.totalBalance ?? available
  const hasHeld = compareMoney(held, '0.00') > 0
  const isAgent = user?.role === 'agent'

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
          <>
            <Link className="btn btn--secondary" to="/pay">
              <PayIcon size={16} />
              <span>{en.nav.pay}</span>
            </Link>
            <Button
              ref={topUpButton}
              icon={<PlusIcon size={16} />}
              onClick={topUpOpen ? closeTopUp : openTopUp}
              aria-expanded={topUpOpen}
              aria-controls={topUpOpen ? 'wallet-topup' : undefined}
            >
              {strings.topUp}
            </Button>
          </>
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
        className="wallet-summary-section"
        aria-labelledby="wallet-balance-label"
      >
        {walletQuery.isPending ? (
          <SkeletonCard rows={3} />
        ) : walletQuery.isError && !wallet ? (
          <ErrorState
            message={userMessage(walletQuery.error)}
            onRetry={() => {
              void walletQuery.refetch()
            }}
          />
        ) : wallet ? (
          <Card variant="elevated" className="wallet-summary">
            <dl className="wallet-summary__grid">
              <div className="wallet-summary__metric wallet-summary__metric--primary">
                <dt className="wallet-summary__label" id="wallet-balance-label">
                  {strings.available}
                </dt>
                <dd className="wallet-summary__value">
                  <AmountDisplay value={available} size="display" />
                </dd>
                <dd className="wallet-summary__hint">{strings.availableNote}</dd>
              </div>

              <div className="wallet-summary__metric">
                <dt className="wallet-summary__label">{strings.held}</dt>
                <dd className="wallet-summary__value">
                  <AmountDisplay value={held} size="lg" />
                </dd>
                <dd className="wallet-summary__hint">{strings.heldNote}</dd>
              </div>

              <div className="wallet-summary__metric">
                <dt className="wallet-summary__label">{strings.total}</dt>
                <dd className="wallet-summary__value">
                  <AmountDisplay value={total} size="lg" />
                </dd>
                <dd className="wallet-summary__hint">{strings.totalNote}</dd>
              </div>
            </dl>

            {hasHeld ? (
              <div className="wallet-summary__heldBanner">
                <StatusBanner
                  tone="unknown"
                  title={strings.held}
                  description={strings.heldNote}
                />
              </div>
            ) : null}
          </Card>
        ) : null}
      </section>

      {topUpOpen ? (
        <div id="wallet-topup" className="wallet-topup">
          {isAgent ? (
            <TopUpForm onCancel={closeTopUp} onSuccess={finishTopUp} />
          ) : (
            <CustomerTopUpInfo accountId={user?.id} onClose={closeTopUp} />
          )}
        </div>
      ) : null}

      <section
        className="wallet-activity"
        aria-labelledby="wallet-activity-heading"
      >
        <div className="wallet-activity__header">
          <h2 className="wallet-activity__heading" id="wallet-activity-heading">
            {strings.activityTitle}
          </h2>
        </div>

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
            icon={<WalletIcon size={20} />}
            title={strings.emptyTitle}
            description={strings.emptyDescription}
            action={
              topUpOpen ? undefined : (
                <Button variant="secondary" onClick={openTopUp}>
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

            <Pagination
              hasMore={transactionsQuery.hasNextPage}
              loading={transactionsQuery.isFetchingNextPage}
              label={strings.loadMore}
              loadingLabel={strings.loadingMore}
              onLoadMore={() => {
                void transactionsQuery.fetchNextPage()
              }}
            />
          </>
        )}
      </section>
    </>
  )
}
