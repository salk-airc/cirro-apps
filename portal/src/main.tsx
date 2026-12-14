// Startup from the Cirro app kit's template (github.com/CirroBio/Cirro-app-kit, templates/app):
// load the tenant's sign-in settings, finish or offer sign-in, then create the DataService.
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { DataService } from '@cirrobio/sdk';
import { Button } from '@salk-airc/ui/button';
import { ThemeProvider } from '@salk-airc/ui/theme-provider';
import { config, configProblems } from './config';
import { ConfigError } from './ConfigError';
import { REDIRECT_URI, activeUser, createSignIn, currentUser, signOut } from './auth';
import { App } from './App';
import { Page, PageHeader } from './viewer-ui';
import './styles.css';

const root = createRoot(document.getElementById('root')!);
const render = (node: ReactNode) => root.render(<StrictMode><ThemeProvider>{node}</ThemeProvider></StrictMode>);

function showError(e: unknown) {
  render(
    <Page>
      <PageHeader title="Cirro apps" />
      <p role="alert" className="mt-6 text-destructive">{e instanceof Error ? e.message : String(e)}</p>
      <Button className="mt-4" variant="outline" onClick={() => window.location.assign(REDIRECT_URI)}>Try again</Button>
    </Page>
  );
}

async function start() {
  // A failed return from sign-in, usually a registration that doesn't match. Show it rather
  // than offering to sign in again, which would fail the same way.
  const returned = new URLSearchParams(window.location.search);
  if (returned.has('error')) {
    throw new Error(`Sign-in failed: ${returned.get('error_description') ?? returned.get('error')}`);
  }

  const userManager = await createSignIn(config.url, config.devClientId);
  const user = await currentUser(userManager);
  if (!user) {
    render(
      <Page>
        <PageHeader eyebrow="Salk Institute" title="Cirro apps" />
        <p className="mt-6 max-w-[62ch] text-muted-foreground">
          Apps for looking at your lab's data in Cirro. Sign in with your Salk account through Cirro to see yours.
        </p>
        <Button className="mt-5" onClick={() => userManager.signinRedirect().catch(showError)}>Sign in with Cirro</Button>
      </Page>
    );
    return;
  }

  const dataService = new DataService({
    basePath: `${config.url}/api`,
    tokenGetter: async () => {
      const current = await activeUser(userManager);
      if (!current) throw new Error('Signed out');
      return current.access_token;
    },
  });
  render(
    <App
      dataService={dataService}
      username={String(user.profile['cognito:username'] ?? user.profile.sub)}
      onSignOut={() => signOut(userManager).catch(showError)}
    />
  );
}

if (configProblems.length) {
  render(<ConfigError problems={configProblems} />);
} else {
  start().catch(showError);
}
