import { Redirect } from 'expo-router';

/** On the web the landing page answers here; in the phone apps this opens straight to the issues. */
export default function Start() {
  return <Redirect href="/issues" />;
}
