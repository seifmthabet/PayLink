import { Link } from 'react-router-dom'
import { Button } from '../components/Button'
import { Field } from '../components/Field'
import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'

const strings = en.pages.register

export function RegisterPage() {
  return (
    <main className="page-narrow">
      <PageTitle title={strings.title} description={strings.description} />

      <form
        className="form-stack"
        onSubmit={(event) => event.preventDefault()}
      >
        <Field label={strings.name} name="name" autoComplete="name" />
        <Field label={strings.phone} name="phone" type="tel" autoComplete="tel" />
        <Field label={strings.email} name="email" type="email" autoComplete="email" />
        <Field
          label={strings.password}
          name="password"
          type="password"
          autoComplete="new-password"
          hint={strings.passwordHint}
        />
        <Button variant="primary" type="submit">
          {strings.submit}
        </Button>
      </form>

      <p className="page-note">
        {strings.haveAccount} <Link to="/login">{strings.loginLink}</Link>
      </p>
    </main>
  )
}
