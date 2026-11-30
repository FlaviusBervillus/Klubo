/** Modèle pour `electron/nas-sync-defaults.js` (fichier réel, non commité — voir .gitignore).
 *
 * Copier ce fichier en `nas-sync-defaults.js` et y renseigner l'URL et la clé API du serveur de
 * sync NAS du club, AVANT de construire l'app (`npm run electron:build`). Ces valeurs sont alors
 * intégrées au build : un nouveau poste peut rejoindre automatiquement le NAS dès son premier
 * démarrage, sans que personne n'ait à les ressaisir (voir lib/auth-context.tsx, flux de premier
 * démarrage). Un trésorier peut toujours les remplacer depuis Paramètres → Synchronisation NAS si
 * le serveur change — cette valeur en base de données prime alors sur celle-ci.
 */
module.exports = {
  DEFAULT_SERVER_URL: "",
  DEFAULT_API_KEY: "",
}
