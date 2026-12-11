import { Link } from 'react-router-dom'
import { Button } from '../components/Button'
import { Field } from '../components/Field'
import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'

const strings = en.pages.login

export function LoginPage() {
  return (
    <main className="page-narrow">
      <PageTitle title={strings.title} description={strings.description} />

      <form
        className="form-stack"
        onSubmit={(event) => event.preventDefault()}
      >
        <Field
          label={strings.identifier}
          name="identifier"
          autoComplete="username"
          hint={strings.identifierHint}
        />
        <Field
          label={strings.password}
          name="password"
          type="password"
          autoComplete="current-password"
        />
        <Button variant="primary" type="submit">
          {strings.submit}
        </Button>
      </form>

      <p className="page-note">
        {strings.noAccount} <Link to="/register">{strings.registerLink}</Link>
      </p>
    </main>
  )
}
