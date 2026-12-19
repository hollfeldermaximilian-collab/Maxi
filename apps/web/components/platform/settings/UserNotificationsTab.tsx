"use client";
/** Benachrichtigungen für registrierte Nutzer: E-Mail für eigene Alarme (nur an die bestätigte Adresse). */
import { Panel, Toggle } from "@/components/ui";
import { usePref } from "@/lib/prefs";

type NotificationPrefs = { email?: boolean };

export function UserNotificationsTab() {
  const [prefs, setPrefs] = usePref<NotificationPrefs>("notifications", {});
  const email = prefs.email !== false;
  return (
    <Panel title="Benachrichtigungen">
      <div className="flex max-w-2xl flex-col gap-4 pb-4">
        <Toggle
          checked={email}
          onChange={(v) => void setPrefs({ ...prefs, email: v })}
          label="Alarme per E-Mail"
          description="Ausgelöste eigene Alarme gehen an Ihre bestätigte E-Mail-Adresse, sofern beim Alarm der Kanal E-Mail gewählt ist und der Betreiber den E-Mail-Versand eingerichtet hat."
        />
        <p className="text-xs text-faint">Alarme erscheinen außerdem immer unter „Alerts“. Es werden keine Werbe-E-Mails versendet.</p>
      </div>
    </Panel>
  );
}
