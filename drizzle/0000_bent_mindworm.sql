CREATE TABLE `watchlists` (
	`owner` text PRIMARY KEY NOT NULL,
	`symbols` text NOT NULL,
	`revision` integer NOT NULL
);
