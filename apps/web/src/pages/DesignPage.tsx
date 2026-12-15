import { useState } from 'react'
import { DotBadge, NumericBadge } from '../components/Badge'
import { Breadcrumbs } from '../components/Breadcrumbs'
import { Button } from '../components/Button'
import { Card } from '../components/Card'
import { Dialog } from '../components/Dialog'
import { Dropdown } from '../components/Dropdown'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { Field } from '../components/Field'
import { AmountDisplay, ReferenceId, StatusBanner } from '../components/Financial'
import {
  CheckIcon,
  CopyIcon,
  PayIcon,
  PlusIcon,
  SearchIcon,
} from '../components/Icons'
import { PageTitle } from '../components/PageTitle'
import { SkeletonCard } from '../components/Skeleton'
import { Spinner } from '../components/Spinner'
import { Table } from '../components/Table'
import { Tag } from '../components/Tag'
import type { TagTone } from '../components/Tag'
import { Toast } from '../components/Toast'
import { en } from '../i18n/en'
import './DesignPage.css'

const strings = en.pages.design
const buttons = en.components.button
const tags = en.components.tag
const fields = strings.fields

const tagTones: TagTone[] = ['gray', 'green', 'red', 'yellow', 'blue', 'unknown']

const paletteSwatches = [
  { name: 'Deep Ocean', hex: '#126B72', varName: '--primary', ink: '#FFFFFF' },
  { name: 'Sea Teal', hex: '#35AFA7', varName: '--color-sea-teal', ink: '#203638' },
  { name: 'Aqua Mist', hex: '#DDF3ED', varName: '--primary-container', ink: '#002022' },
  { name: 'Ocean Blue', hex: '#75C9D0', varName: '--color-ocean-blue', ink: '#203638' },
  { name: 'Beach Sand', hex: '#F2E8D5', varName: '--secondary-container', ink: '#203638' },
  { name: 'Soft Cream', hex: '#FAF8F1', varName: '--surface', ink: '#203638' },
]

interface SampleRow {
  id: string
  reference: string
  biller: string
  amount: string
  status: TagTone
  statusLabel: string
}

const sampleRows: SampleRow[] = [
  {
    id: 'row-1',
    reference: 'PL-2026-00000042',
    biller: 'ElectroCo · Prepaid',
    amount: '215.00',
    status: 'green',
    statusLabel: 'Paid',
  },
  {
    id: 'row-2',
    reference: 'PL-2026-00000043',
    biller: 'AquaCo · Water',
    amount: '123.00',
    status: 'unknown',
    statusLabel: 'Unresolved',
  },
]

export function DesignPage() {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selectedRows, setSelectedRows] = useState<Set<string>>(() => new Set(['row-1']))

  const toggleRow = (key: string) => {
    setSelectedRows((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleAll = () => {
    setSelectedRows((current) =>
      current.size === sampleRows.length
        ? new Set()
        : new Set(sampleRows.map((row) => row.id)),
    )
  }

  return (
    <>
      <PageTitle
        title={strings.title}
        description={strings.description}
        actions={
          <Dropdown
            triggerLabel="Quick actions"
            items={[
              { id: 'dialog', label: 'Open confirmation dialog', onSelect: () => setDialogOpen(true) },
              { id: 'copy', label: 'Copy sample reference', onSelect: () => undefined, icon: <CopyIcon size={14} /> },
            ]}
          />
        }
      />

      <Breadcrumbs
        items={[
          { label: 'PayLink', to: '/wallet' },
          { label: strings.title },
        ]}
      />

      <section className="design-section" aria-labelledby="design-palette">
        <h2 className="design-section__title" id="design-palette">
          Mediterranean Summer palette
        </h2>
        <div className="design-swatches">
          {paletteSwatches.map((swatch) => (
            <div
              key={swatch.name}
              className="design-swatch"
              style={{ background: `var(${swatch.varName})`, color: swatch.ink }}
            >
              <span className="design-swatch__name">{swatch.name}</span>
              <span className="mono-sm">{swatch.hex}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="design-section" aria-labelledby="design-layout">
        <h2 className="design-section__title" id="design-layout">
          {strings.sections.layout}
        </h2>
        <p className="design-note">{strings.layoutNote}</p>
      </section>

      <section className="design-section" aria-labelledby="design-type">
        <h2 className="design-section__title" id="design-type">
          {strings.sections.type}
        </h2>
        <Card>
          <div className="design-stack">
            <p className="design-display-sample">EGP 12,450.00</p>
            <p>{strings.typeBody}</p>
            <p className="design-note">{strings.typeMuted}</p>
            <div className="design-money">
              <span className="design-money__label">{strings.moneyLabel}</span>
              <AmountDisplay value="350.00" size="lg" />
              <ReferenceId value="PL-2026-00000042" copyable />
            </div>
          </div>
        </Card>
      </section>

      <section className="design-section" aria-labelledby="design-buttons">
        <h2 className="design-section__title" id="design-buttons">
          {strings.sections.buttons}
        </h2>
        <div className="design-stack">
          <div className="design-row">
            <Button variant="primary">{buttons.primary}</Button>
            <Button variant="secondary" icon={<PlusIcon size={16} />}>
              With icon
            </Button>
            <Button variant="ghost">{buttons.ghost}</Button>
            <Button variant="danger">{buttons.danger}</Button>
            <Button variant="icon" aria-label="Search">
              <SearchIcon size={16} />
            </Button>
          </div>
          <div className="design-row">
            <Button variant="primary" loading>
              {buttons.loading}
            </Button>
            <Button disabled>{buttons.disabled}</Button>
            <Button variant="secondary" onClick={() => setDialogOpen(true)}>
              Open dialog
            </Button>
          </div>
          <p className="design-note">{strings.buttonLoadingNote}</p>
          <p className="design-note">{strings.buttonDisabledNote}</p>
        </div>
      </section>

      <section className="design-section" aria-labelledby="design-cards">
        <h2 className="design-section__title" id="design-cards">
          Cards
        </h2>
        <div className="design-grid">
          <Card variant="elevated">
            <h4>Elevated card</h4>
            <p className="design-note">Ambient shadow and 20px radius for key summaries.</p>
          </Card>
          <Card variant="action">
            <h4>Action card</h4>
            <p className="design-note">Low-contrast cream container for forms and tools.</p>
          </Card>
          <Card variant="interactive" selected>
            <h4>Interactive selected</h4>
            <p className="design-note">Hover and active selection border for biller steps.</p>
          </Card>
        </div>
      </section>

      <section className="design-section" aria-labelledby="design-tags">
        <h2 className="design-section__title" id="design-tags">
          {strings.sections.tags} &amp; badges
        </h2>
        <div className="design-stack">
          <div className="design-row">
            {tagTones.map((tone) => (
              <Tag key={tone} tone={tone}>
                {tone === 'unknown' ? 'Unresolved' : tags[tone]}
              </Tag>
            ))}
          </div>
          <div className="design-row">
            <NumericBadge count={3} tone="primary" label="3 notifications" />
            <NumericBadge count={120} tone="warning" label="Over 99 items" />
            <DotBadge tone="success" label="Active" />
            <DotBadge tone="unknown" label="Confirmation pending" />
          </div>
        </div>
      </section>

      <section className="design-section" aria-labelledby="design-fields">
        <h2 className="design-section__title" id="design-fields">
          {strings.sections.fields}
        </h2>
        <div className="design-stack">
          <div className="design-grid">
            <Field
              label={fields.email}
              type="email"
              placeholder={fields.emailPlaceholder}
              hint={fields.emailHint}
              leadingIcon={<PayIcon size={16} />}
            />
            <Field
              label={fields.phone}
              type="tel"
              defaultValue={fields.phoneValue}
            />
            <Field
              label={fields.amount}
              inputMode="decimal"
              placeholder={fields.amountPlaceholder}
              error={fields.amountError}
            />
            <Field
              label={fields.reference}
              defaultValue={fields.referenceValue}
              trailingIcon={<CheckIcon size={16} />}
              disabled
            />
          </div>
          <p className="design-note">{strings.fieldNote}</p>
        </div>
      </section>

      <section className="design-section" aria-labelledby="design-tables">
        <h2 className="design-section__title" id="design-tables">
          Tables
        </h2>
        <Table
          ariaLabel="Sample payment table"
          variant="selectable"
          rows={sampleRows}
          getRowKey={(row) => row.id}
          selectedKeys={selectedRows}
          onToggleRow={toggleRow}
          onToggleAll={toggleAll}
          columns={[
            {
              key: 'reference',
              header: 'Reference',
              render: (row) => <span className="mono">{row.reference}</span>,
            },
            {
              key: 'biller',
              header: 'Biller',
              render: (row) => row.biller,
            },
            {
              key: 'status',
              header: 'Status',
              render: (row) => <Tag tone={row.status}>{row.statusLabel}</Tag>,
            },
            {
              key: 'amount',
              header: 'Total',
              align: 'end',
              numeric: true,
              render: (row) => <AmountDisplay value={row.amount} />,
            },
          ]}
        />
      </section>

      <section className="design-section" aria-labelledby="design-feedback">
        <h2 className="design-section__title" id="design-feedback">
          {strings.sections.feedback}
        </h2>
        <div className="design-stack">
          <div className="design-row">
            <Spinner />
            <Spinner size="sm" />
          </div>
          <p className="design-note">{strings.spinnerNote}</p>
          <StatusBanner
            tone="unknown"
            title="Biller confirmation unresolved"
            description="Your funds remain safely held while we await confirmation from the biller. Do not submit this payment again."
          />
          <SkeletonCard />
          <EmptyState
            title={en.components.empty.title}
            description={en.components.empty.description}
            action={<Button variant="secondary">{buttons.submit}</Button>}
          />
          <ErrorState
            message={en.components.error.message}
            onRetry={() => undefined}
          />
          <p className="design-note">{strings.retryNote}</p>
        </div>
      </section>

      <section className="design-section" aria-labelledby="design-toast">
        <h2 className="design-section__title" id="design-toast">
          {strings.sections.toast}
        </h2>
        <div className="design-stack">
          <Toast
            message={en.components.toast.success}
            tone="success"
            onDismiss={() => undefined}
          />
          <Toast message={en.components.toast.info} />
          <Toast
            message={en.components.toast.danger}
            tone="danger"
            onDismiss={() => undefined}
          />
          <p className="design-note">{strings.toastNote}</p>
        </div>
      </section>

      <Dialog
        open={dialogOpen}
        title="Confirm action"
        description="Modals use the surface container token with ambient shadow and Escape handling."
        onClose={() => setDialogOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialogOpen(false)}>
              {en.common.cancel}
            </Button>
            <Button onClick={() => setDialogOpen(false)}>Done</Button>
          </>
        }
      >
        <p className="design-note">
          Dialog content respects 8px spacing and keyboard focus management.
        </p>
      </Dialog>
    </>
  )
}
