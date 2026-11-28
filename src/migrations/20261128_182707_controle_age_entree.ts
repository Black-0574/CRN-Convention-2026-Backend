import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`titulaires\` ADD \`age_verifie_le\` text;`)
  await db.run(sql`ALTER TABLE \`titulaires\` ADD \`age_verifie_par\` text;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`titulaires\` DROP COLUMN \`age_verifie_le\`;`)
  await db.run(sql`ALTER TABLE \`titulaires\` DROP COLUMN \`age_verifie_par\`;`)
}
