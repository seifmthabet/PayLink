import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { Field } from '../components/Field'
import { PageTitle } from '../components/PageTitle'
import { Spinner } from '../components/Spinner'
import { Tag } from '../components/Tag'
import type { TagTone } from '../components/Tag'
import { Toast } from '../components/Toast'
import { en } from '../i18n/en'
import './DesignPage.css'

const strings = en.pages.design
const buttons = en.components.button
const tags = en.components.tag
const fields = strings.fields

const tagTones: TagTone[] = ['gray', 'green', 'red', 'yellow', 'blue']

export function DesignPage() {
  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />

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
        <div className="design-stack">
          <p>{strings.typeBody}</p>
          <p className="design-note">{strings.typeMuted}</p>
          <div className="design-money">
            <span className="design-money__label">{strings.moneyLabel}</span>
            <span className="design-money__amount">
              <span className="money">350.00</span>
              <span className="design-money__currency">
                {en.common.currency}
              </span>
            </span>
          </div>
        </div>
      </section>

      <section className="design-section" aria-labelledby="design-buttons">
        <h2 className="design-section__title" id="design-buttons">
          {strings.sections.buttons}
        </h2>
        <div className="design-stack">
          <div className="design-row">
            <Button variant="primary">{buttons.primary}</Button>
            <Button variant="ghost">{buttons.ghost}</Button>
            <Button variant="danger">{buttons.danger}</Button>
          </div>
          <div className="design-row">
            <Button variant="primary" loading>
              {buttons.loading}
            </Button>
            <Button disabled>{buttons.disabled}</Button>
          </div>
          <p className="design-note">{strings.buttonLoadingNote}</p>
          <p className="design-note">{strings.buttonDisabledNote}</p>
        </div>
      </section>

      <section className="design-section" aria-labelledby="design-tags">
        <h2 className="design-section__title" id="design-tags">
          {strings.sections.tags}
        </h2>
        <div className="design-row">
          {tagTones.map((tone) => (
            <Tag key={tone} tone={tone}>
              {tags[tone]}
            </Tag>
          ))}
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
              disabled
            />
          </div>
          <p className="design-note">{strings.fieldNote}</p>
        </div>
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
          <EmptyState
            title={en.components.empty.title}
            description={en.components.empty.description}
            action={<Button variant="ghost">{buttons.submit}</Button>}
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
    </>
  )
}
