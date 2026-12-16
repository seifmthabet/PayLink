import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { AmountDisplay, StatusBanner } from '../../components/Financial'
import { PayIcon, PlusIcon, WalletIcon } from '../../components/Icons'
import { PageTitle } from '../../components/PageTitle'
import { Pagination } from '../../components/Pagination'
import { SkeletonCard } from '../../components/Skeleton'
import { Spinner } from '../../components/Spinner'
import { Toast } from '../../components/Toast'
import { requestIdOf, userMessage } from '../../api/errors'
import type { TopUp } from '../../api/types'
import { en } from '../../i18n/en'
import { compareMoney, formatEgp } from '../../lib/money'
import { TopUpForm } from './TopUpForm'
import type { TopUpOutcome } from './TopUpForm'
import { TransactionList } from './TransactionList'
import { useWalletQuery, useWalletTransactionsQuery } from './queries'
import './WalletPage.css'

const strings = en.pages.wallet

export function WalletPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const walletQuery = useWalletQuery()
  const transactionsQuery = useWalletTransactionsQuery()
  const [topUpOpen, setTopUpOpen] = useState(
    () => searchParams.get('topup') === '1',
  )
  const [notice, setNotice] = useState<{
    tone: 'success' | 'info'
    message: string
    receipt?: TopUp
  } | null>(null)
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
    if (searchParams.has('topup')) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.delete('topup')
          return next
        },
        { replace: true },
      )
    }
  }, [searchParams, setSearchParams])

  const finishTopUp = useCallback(
    (outcome?: TopUpOutcome) => {
      closeTopUp()
      setNotice({
        tone: outcome?.replayed ? 'info' : 'success',
        message: outcome?.replayed ? strings.replayedNotice : strings.success,
        receipt: outcome?.topUp,
      })
    },
    [closeTopUp],
  )

  const wallet = walletQuery.data
  const available = wallet?.availableBalance ?? '0.00'
  const held = wallet?.heldBalance ?? '0.00'
  const total = wallet?.totalBalance ?? available
  const hasHeld = compareMoney(held, '0.00') > 0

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
            tone={notice.tone}
            message={notice.message}
            onDismiss={() => setNotice(null)}
          />
          {notice.receipt ? (
            <p className="wallet-form__description">
              {[
                notice.receipt.method
                  ? strings.methodLabel[notice.receipt.method]
                  : undefined,
                notice.receipt.reference,
                notice.receipt.amount
                  ? formatEgp(notice.receipt.amount)
                  : undefined,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          ) : null}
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
            requestId={requestIdOf(walletQuery.error)}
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
          <TopUpForm onCancel={closeTopUp} onSuccess={finishTopUp} />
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
            requestId={requestIdOf(transactionsQuery.error)}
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
                  requestId={requestIdOf(transactionsQuery.error)}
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
