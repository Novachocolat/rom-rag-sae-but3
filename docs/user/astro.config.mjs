// @ts-check
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'

// In this npm-workspaces monorepo, the root node_modules hoists an older
// `cookie` that shadows the one astro itself depends on when its build resolves
// a bare `cookie` import from outside astro/node_modules/.
const astroDir = new URL('.', import.meta.resolve('astro/package.json'))
const astroCookie = fileURLToPath(new URL('node_modules/cookie', astroDir))

// https://astro.build/config
export default defineConfig({
  site: 'https://novachocolat.github.io',
  base: '/rom-rag-sae-but3',
  vite: {
    resolve: {
      alias: { cookie: astroCookie },
    },
  },
  integrations: [
    starlight({
      title: 'ROM RAG — Manuel utilisateur',
      defaultLocale: 'root',
      locales: {
        root: { label: 'Français', lang: 'fr' },
      },
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/Novachocolat/rom-rag-sae-but3',
        },
      ],
      sidebar: [
        {
          label: 'Prise en main',
          items: [
            { label: 'Découvrir ROM RAG', slug: 'guides/decouvrir-rom-rag' },
            { label: 'Premiers pas', slug: 'guides/premiers-pas' },
            {
              label: 'Où placer mes ROMs ?',
              slug: 'guides/ou-placer-mes-roms',
            },
            {
              label: 'Importer les catalogues',
              slug: 'guides/importer-les-catalogues',
            },
            {
              label: 'Compte et connexion',
              slug: 'guides/compte-et-connexion',
            },
          ],
        },
        {
          label: 'Utiliser',
          items: [
            {
              label: "Vue d'ensemble",
              slug: 'guides/utiliser-l-application',
            },
            {
              label: 'Analyser un dossier',
              slug: 'guides/analyser-un-dossier',
            },
            {
              label: 'Parcourir la bibliothèque',
              slug: 'guides/parcourir-la-bibliotheque',
            },
            { label: "La fiche d'un jeu", slug: 'guides/fiche-d-un-jeu' },
            { label: 'Les collections', slug: 'guides/collections' },
            {
              label: 'Valider les propositions',
              slug: 'guides/valider-les-propositions',
            },
          ],
        },
        {
          label: 'Comprendre',
          items: [
            { label: "L'IA dans ROM RAG", slug: 'guides/l-ia-dans-rom-rag' },
            {
              label: 'Le jeu de démonstration',
              slug: 'guides/jeu-de-demonstration',
            },
          ],
        },
        {
          label: 'Référence',
          items: [
            {
              label: 'Statuts et confiance',
              slug: 'reference/statuts-et-confiance',
            },
            { label: 'Glossaire', slug: 'reference/glossaire' },
            { label: 'Dépannage', slug: 'reference/depannage' },
            { label: 'Mentions légales', slug: 'reference/mentions-legales' },
          ],
        },
      ],
      editLink: {
        baseUrl:
          'https://github.com/Novachocolat/rom-rag-sae-but3/edit/main/docs/user/',
      },
    }),
  ],
})
