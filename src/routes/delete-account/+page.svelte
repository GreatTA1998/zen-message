<svelte:head>
  <title>Delete your account — Zen Message</title>
</svelte:head>

<main>
  <h1>Delete your Zen Message account</h1>
  <p>Zen Message (Android package <code>com.greatta1998.zenmessage</code>, made by Elton Lin) lets you delete your account and its data at any time, in the app or by email.</p>

  <h2>Delete in the app</h2>
  <ol>
    <li>Open Zen Message and sign in.</li>
    <li>Tap your profile circle at the top right.</li>
    <li>Tap the three dots, then <strong>Delete account</strong>.</li>
    <li>Type your name to confirm, then tap <strong>Delete</strong>.</li>
  </ol>
  <p>Your account is deleted right away.</p>

  <h2>Delete by email</h2>
  <p>If you cannot use the app, email <a href="mailto:elton@explanations.io?subject=Delete%20my%20Zen%20Message%20account">elton@explanations.io</a> from the email address linked to the Google or Apple account you sign in with, and include your Zen Message ID or nickname if you know it. We may ask you to confirm that the account is yours. Requests are completed within 30 days, usually much sooner.</p>

  <h2>What is deleted</h2>
  <ul>
    <li>your sign-in link (Google or Apple identifier and the verified email from sign-in) and your sign-in account</li>
    <li>your profile: nickname, short ID and profile photo</li>
    <li>your contacts, your blocked list and your notification push token</li>
    <li>the messages, photos and drawings you sent or received in one-to-one chats, and the messages you sent in groups</li>
    <li>reports you filed</li>
  </ul>
  <p>People who had you as a contact may still see a placeholder saying your account was deleted, with your first name, until they remove that chat. Messages other people sent in groups you were in stay in those groups.</p>

  <h2>What may be kept</h2>
  <p>Crash reports (Firebase Crashlytics) and server logs are kept only for a limited time by our service providers and expire automatically. Nothing is kept for advertising.</p>

  <p><a href="/privacy">Privacy policy</a> · <a href="/support">Support</a></p>
</main>

<style>
  main {
    max-width: 40rem;
    margin: 48px auto;
    padding: 0 24px 48px;
    color: #1c1c1c;
    font-family: Georgia, 'Times New Roman', serif;
    font-size: 1.05rem;
    line-height: 1.55;
    background: #fff;
  }

  h1 {
    font-size: 1.8rem;
    line-height: 1.2;
    margin: 0 0 16px;
  }

  h2 {
    font-size: 1.2rem;
    margin: 28px 0 8px;
  }

  a {
    color: #1c1c1c;
  }
</style>
