import registry from '../../backend/src/shared/editorial-countries.json';
export * from '../../backend/src/shared/editorial';
export const EDITORIAL_COUNTRY_CODES = registry.countries.map((country) => country.code);
