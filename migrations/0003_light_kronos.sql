ALTER TABLE `articles` ADD `lang` text DEFAULT 'id' NOT NULL;--> statement-breakpoint
ALTER TABLE `articles` ADD `translation_of` integer REFERENCES articles(id) ON DELETE SET NULL;