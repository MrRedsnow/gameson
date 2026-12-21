import type { Metadata } from "next";
import { GamesonContact, GamesonLegal } from "@/components/gameson-legal";

export const metadata: Metadata = {
  title: "Datenschutz – Gameson",
  description: "Wie Gameson Spielstände, Anmeldedaten, Profilfotos und Catan-Siege verarbeitet und wie du deine Rechte ausübst.",
};

export default function Datenschutz() {
  return <GamesonLegal title="Datenschutz" intro={<>
    Du kannst ohne Konto spielen. Sobald dein Profil einen Catan-Sieg hat, sind dein Profilname,
    dein Foto, dein Rang und deine Siege weltweit sichtbar. <a href="#loeschung">So lässt du dein Konto löschen.</a>
  </>}>
    <h2>Wer ist verantwortlich?</h2>
    <p>Iason Laskaridis betreibt Gameson und ist für die Verarbeitung deiner Daten verantwortlich.
      Du erreichst ihn unter <GamesonContact />.</p>

    <h2>Spielen und Zuschauen</h2>
    <p>Bei jedem Seitenaufruf verarbeitet der Server deine IP-Adresse und die angefragte Adresse, um die Seite auszuliefern.
      Gameson nutzt daraus abgeleitete, zeitlich wechselnde Prüfwerte, um Lobbys im selben Netzwerk zu finden
      und zu viele Anfragen zu begrenzen. Dafür braucht Gameson keinen GPS-Standort.</p>
    <p>Bei Onlinepartien speichert Gameson den Lobby- und Rundennamen, deinen Platz, eine Sitzungskennung
      und den Spielstand. Je nach Spiel gehören dazu etwa Rollen, Züge, Abstimmungen oder Antworten.
      Die Gruppe sieht die Angaben, die nach den jeweiligen Spielregeln sichtbar sind.</p>
    <p>Sichtbare Lobbys können in der Spielsuche erscheinen. Bei Catan können auch Außenstehende laufende
      öffentliche Partien mit Rundennamen und Spielzügen verfolgen. Bei ausgeblendeten Lobbys reicht
      ein passender Code oder Link zum Zuschauen. Lokale Partien an einem Gerät bleiben auf diesem Gerät.</p>

    <h2>Anmeldung mit Google oder Steam</h2>
    <p>Wenn du einen Anbieter auswählst, öffnet sich dessen Anmeldeseite. Er erhält deine IP-Adresse
      und die Information, dass du dich bei Gameson anmelden möchtest. Dein Passwort gibst du dort ein.
      Gameson übernimmt weder dein Passwort noch deine E-Mail-Adresse.</p>
    <ul>
      <li><strong>Google</strong> bestätigt deine Kontokennung. Gameson fordert die Berechtigungen <code>openid</code> und
        {" "}<code>profile</code> an. Google kann dabei auch deinen Namen und die Adresse deines Profilfotos übermitteln.
        Gameson verwendet aus diesen Profilangaben nur das Foto.</li>
      <li><strong>Steam</strong> bestätigt deine Steam-ID über OpenID. Damit kann Gameson dein öffentliches
        Profilbild bei Steam abrufen.</li>
    </ul>
    <p>Um dich wiederzuerkennen, speichert Gameson einen Prüfwert aus Anbieter und Kontokennung.
      Dein Gameson-Profil erhält eine eigene ID und zunächst einen automatisch erzeugten Namen.
      Die Anmeldekennung des Anbieters erscheint nicht in der Rangliste.</p>

    <h2>Dein Profilfoto</h2>
    <p>Beim ersten Anmelden ruft der Gameson-Server dein verfügbares Profilfoto automatisch beim Anbieter ab.
      Dein Browser verkleinert es auf 160 × 160 Pixel und sendet diese JPEG-Datei an Gameson.
      Die für den Import hinterlegte Bildadresse ist höchstens zehn Minuten nutzbar.
      Gameson löscht sie beim Speichern oder Entfernen eines Fotos, sonst bei der nächsten Anmeldung nach Ablauf der Frist.</p>
    <p>Du kannst auf der Spielauswahl deinen Profilnamen ändern, das Foto entfernen oder ein eigenes Bild wählen.
      Bei eigenen Fotos überträgt der Browser nur das verkleinerte Bild. Eine erneute Anmeldung setzt deine Änderungen
      nicht zurück. Dein Profil beim Anbieter bleibt unverändert.</p>

    <h2>Catan-Siege und öffentliche Rangliste</h2>
    <p>Beim Erstellen oder Betreten einer Online-Lobby ordnet Gameson deinen Platz dem angemeldeten Konto
      oder einer Gastkennung zu. Für jeden Sieg speichert Gameson die Partiekennung, den Zeitpunkt und diese
      Zuordnung. Das gilt auch für private Lobbys. Dein Rundenname kann vom Profilnamen abweichen.</p>
    <p>Die Rangliste ist ohne Anmeldung abrufbar. Sie enthält die Gameson-Profil-ID, den aktuellen Profilnamen,
      das Profilbild, den Rang und die Zahl der Siege. Erst nach der Übernahme erscheinen Gastsiege in der Rangliste.</p>
    <p>Nach der Anmeldung kannst du alle offenen Siege der Gastkennung auf einmal übernehmen.
      <strong> Auf geteilten Geräten können Siege anderer Personen dabei sein.</strong> Wenn du überspringst,
      merkt sich Gameson den aktuellen Stand für dieses Konto und fragt bei neuen Gastsiegen erneut.</p>

    <h2>Cookies und Speicher auf deinem Gerät</h2>
    <ul>
      <li>Ein Cookie sichert den Anmeldevorgang für höchstens zehn Minuten ab.
        Das Sitzungscookie hält dich bis zur Abmeldung, längstens 90 Tage, angemeldet.</li>
      <li>Bei einer Catan-Onlinepartie als Gast speichert Gameson eine zufällige Kennung für bis zu 365 Tage
        in einem Cookie. Sie ermöglicht die spätere Übernahme deiner Siege.</li>
      <li>Der Browser merkt sich deine Einstiegsauswahl, Einstellungen und je nach Spiel Namen, Lobbyzugänge
        und lokale Spielstände. Für das Offline-Spielen speichert er außerdem Seiten und Spieldateien zwischen.</li>
    </ul>
    <p>Du kannst die Websitedaten im Browser löschen. Dann können gespeicherte Partien, Lobbyzugänge und
      der Zugriff auf Gastsiege verloren gehen. Daten auf dem Server bleiben davon unberührt.</p>
    <p>Für Speicherzugriffe, die für eine ausdrücklich gewünschte Funktion unbedingt erforderlich sind,
      gilt <a href="https://www.gesetze-im-internet.de/ttdsg/__25.html">§ 25 Abs. 2 Nr. 2 TDDDG</a>.
      Gameson setzt keine Werbe- oder Trackingdienste ein.</p>

    <h2>Wer erhält Daten?</h2>
    <p>Neben den genannten Mitspielenden, Zuschauern und Besuchern der Rangliste können technische
      Dienstleister für den Serverbetrieb Daten verarbeiten. Schreibst du an den Betreiber, verarbeitet
      auch der E-Mail-Dienst von Google deine Adresse und Nachricht.</p>
    <p>Google und Valve, der Betreiber von Steam, verarbeiten Daten auch außerhalb des Europäischen Wirtschaftsraums,
      insbesondere in den USA. Die Anbieter informieren über ihre Verarbeitung und die jeweiligen Garantien,
      etwa das EU-US Data Privacy Framework oder Standardvertragsklauseln, in den
      {" "}<a href="https://policies.google.com/privacy?hl=de">Datenschutzhinweisen von Google</a>,
      den <a href="https://policies.google.com/privacy/frameworks?hl=de">Hinweisen zu Datenübermittlungen bei Google</a>
      {" "}und der <a href="https://store.steampowered.com/privacy_agreement/?l=german">Datenschutzerklärung von Steam</a>.</p>

    <h2>Wie lange bleiben Daten gespeichert?</h2>
    <p>Gameson bereinigt inaktive Lobbys, wenn das jeweilige Spiel die Bereinigung auslöst.
      Bei Catan, HIVE, CORE BALL und Stadt Land Fluss gilt eine Woche ohne Aktualisierung als Grenze.
      Bei Imposter und Werwolf sind es zwölf Stunden Inaktivität oder 30 Minuten nach dem Ergebnis.
      BAINTPALL prüft im Abstand von zwei Stunden, ob noch jemand verbunden ist, und entfernt leere Räume.</p>
    <p>Profil und zugeordnete Siege bleiben für die Dauer des Kontos gespeichert. Für offene Gastsiege
      gibt es auf dem Server derzeit keine automatische Löschfrist. Die Gültigkeit des Gastcookies
      begrenzt den Zugriff darauf. Kontaktanfragen werden für die Bearbeitung des jeweiligen Anliegens aufbewahrt.</p>

    <h2>Rechtsgrundlagen</h2>
    <p>Für die von dir genutzten Spiel-, Konto- und Ranglistenfunktionen gilt Art. 6 Abs. 1 Buchst. b
      der <a href="https://eur-lex.europa.eu/eli/reg/2016/679/oj?locale=de">Datenschutz-Grundverordnung (DSGVO)</a>.
      Ohne die dafür nötigen Angaben kannst du die jeweilige Funktion nicht nutzen. Ein Foto ist freiwillig.</p>
    <p>Der Schutz vor Missbrauch und die Beantwortung allgemeiner Anfragen beruhen auf berechtigten
      Interessen nach Art. 6 Abs. 1 Buchst. f DSGVO. Das gilt auch für den einmaligen Fotoimport,
      der die Einrichtung des Profils erleichtert, und für das Vormerken von Gastsiegen zur späteren Übernahme.
      Datenschutzanfragen bearbeitet der Betreiber zur Erfüllung seiner gesetzlichen Pflichten nach Art. 6 Abs. 1 Buchst. c DSGVO.</p>

    <h2 id="loeschung">Konto löschen und Rechte ausüben</h2>
    <p>Schreibe an <GamesonContact />, wenn du dein Konto mit den zugehörigen Daten löschen lassen möchtest.
      Nenne deinen Profilnamen und den Anmeldeanbieter. Sende kein Passwort und keine Zugangscodes.
      Bei Rückfragen zur Zuordnung kann der Betreiber einen Nachweis verlangen, dass das Konto dir gehört.</p>
    <p>Du kannst Auskunft und Berichtigung verlangen. Unter den gesetzlichen Voraussetzungen hast du außerdem
      Anspruch auf Löschung, Einschränkung der Verarbeitung und Datenübertragbarkeit. Du kannst dich bei einer
      Datenschutzaufsichtsbehörde beschweren, etwa an deinem Wohnort.</p>
    <p><strong>Dein Widerspruchsrecht.</strong> Du kannst einer Verarbeitung aufgrund berechtigter Interessen
      aus Gründen deiner besonderen Situation jederzeit widersprechen. Schreibe dafür an <GamesonContact />.</p>
  </GamesonLegal>;
}
