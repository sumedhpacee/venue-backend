import { venueDb } from './src/config/db-venue.js';

async function main() {
    try {
        const countResult = await venueDb`SELECT COUNT(*) FROM venues`;
        console.log('Total Venues:', countResult[0].count);
        
        const maxIdResult = await venueDb`SELECT MAX(id) FROM venues`;
        console.log('Max ID:', maxIdResult[0].max);

        const newVenues = await venueDb`SELECT * FROM venues WHERE created_at > '2026-10-01' ORDER BY id DESC`;
        console.log('Recent Venues:', JSON.stringify(newVenues, null, 2));
    } catch (e) {
        console.error(e);
    } finally {
        process.exit(0);
    }
}

main();
