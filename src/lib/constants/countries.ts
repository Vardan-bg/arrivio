import registry from '../../../backend/src/shared/editorial-countries.json';

export type Country = {
  code: string;
  name: string;
  cities: string[];
};

export const COUNTRIES: Country[] = [
  {
    code: 'US', name: 'United States',
    cities: ['New York', 'Los Angeles', 'Chicago', 'Houston', 'Phoenix', 'Philadelphia', 'San Antonio', 'San Diego', 'Dallas', 'San Jose', 'Austin', 'Jacksonville', 'Fort Worth', 'Columbus', 'Charlotte', 'Indianapolis', 'San Francisco', 'Seattle', 'Denver', 'Washington DC'],
  },
  {
    code: 'CA', name: 'Canada',
    cities: ['Toronto', 'Montreal', 'Vancouver', 'Calgary', 'Edmonton', 'Ottawa', 'Winnipeg', 'Quebec City', 'Hamilton', 'Halifax'],
  },
  {
    code: 'GB', name: 'United Kingdom',
    cities: ['London', 'Manchester', 'Birmingham', 'Liverpool', 'Bristol', 'Sheffield', 'Leeds', 'Edinburgh', 'Glasgow', 'Cardiff'],
  },
  {
    code: 'DE', name: 'Germany',
    cities: ['Berlin', 'Hamburg', 'Munich', 'Cologne', 'Frankfurt', 'Stuttgart', 'Düsseldorf', 'Leipzig', 'Dortmund', 'Essen'],
  },
  {
    code: 'FR', name: 'France',
    cities: ['Paris', 'Marseille', 'Lyon', 'Toulouse', 'Nice', 'Nantes', 'Strasbourg', 'Montpellier', 'Bordeaux', 'Lille'],
  },
  {
    code: 'ES', name: 'Spain',
    cities: ['Madrid', 'Barcelona', 'Valencia', 'Seville', 'Zaragoza', 'Malaga', 'Murcia', 'Palma', 'Bilbao', 'Alicante'],
  },
  {
    code: 'IT', name: 'Italy',
    cities: ['Rome', 'Milan', 'Naples', 'Turin', 'Palermo', 'Genoa', 'Bologna', 'Florence', 'Catania', 'Bari'],
  },
  {
    code: 'NL', name: 'Netherlands',
    cities: ['Amsterdam', 'Rotterdam', 'The Hague', 'Utrecht', 'Eindhoven', 'Groningen', 'Maastricht', 'Leiden', 'Delft', 'Arnhem'],
  },
  {
    code: 'BE', name: 'Belgium',
    cities: ['Brussels', 'Antwerp', 'Ghent', 'Charleroi', 'Liège', 'Bruges', 'Namur', 'Leuven', 'Mons', 'Mechelen'],
  },
  {
    code: 'CH', name: 'Switzerland',
    cities: ['Zurich', 'Geneva', 'Basel', 'Bern', 'Lausanne', 'Winterthur', 'Lucerne', 'St. Gallen', 'Lugano', 'Biel'],
  },
  {
    code: 'SE', name: 'Sweden',
    cities: ['Stockholm', 'Gothenburg', 'Malmo', 'Uppsala', 'Linkoping', 'Vasteras', 'Orebro', 'Helsingborg', 'Norrkoping', 'Lund'],
  },
  {
    code: 'NO', name: 'Norway',
    cities: ['Oslo', 'Bergen', 'Trondheim', 'Stavanger', 'Drammen', 'Fredrikstad', 'Kristiansand', 'Tromso', 'Sandnes', 'Bodo'],
  },
  {
    code: 'DK', name: 'Denmark',
    cities: ['Copenhagen', 'Aarhus', 'Odense', 'Aalborg', 'Esbjerg', 'Randers', 'Kolding', 'Horsens', 'Vejle', 'Roskilde'],
  },
  {
    code: 'AU', name: 'Australia',
    cities: ['Sydney', 'Melbourne', 'Brisbane', 'Perth', 'Adelaide', 'Gold Coast', 'Canberra', 'Newcastle', 'Wollongong', 'Hobart'],
  },
  {
    code: 'NZ', name: 'New Zealand',
    cities: ['Auckland', 'Wellington', 'Christchurch', 'Hamilton', 'Tauranga', 'Dunedin', 'Palmerston North', 'Napier', 'Hastings', 'Nelson'],
  },
  {
    code: 'JP', name: 'Japan',
    cities: ['Tokyo', 'Yokohama', 'Osaka', 'Nagoya', 'Sapporo', 'Fukuoka', 'Kobe', 'Kyoto', 'Kawasaki', 'Saitama'],
  },
  {
    code: 'CN', name: 'China',
    cities: ['Beijing', 'Shanghai', 'Guangzhou', 'Shenzhen', 'Chengdu', 'Hangzhou', 'Wuhan', 'Nanjing', 'Xi\'an', 'Chongqing'],
  },
  {
    code: 'IN', name: 'India',
    cities: ['Mumbai', 'Delhi', 'Bangalore', 'Hyderabad', 'Ahmedabad', 'Chennai', 'Kolkata', 'Pune', 'Jaipur', 'Lucknow'],
  },
  {
    code: 'BR', name: 'Brazil',
    cities: ['São Paulo', 'Rio de Janeiro', 'Brasília', 'Salvador', 'Fortaleza', 'Belo Horizonte', 'Manaus', 'Curitiba', 'Recife', 'Porto Alegre'],
  },
  {
    code: 'MX', name: 'Mexico',
    cities: ['Mexico City', 'Guadalajara', 'Monterrey', 'Puebla', 'Tijuana', 'Leon', 'Ciudad Juarez', 'Zapopan', 'Ecatepec', 'Chihuahua'],
  },
  {
    code: 'AR', name: 'Argentina',
    cities: ['Buenos Aires', 'Córdoba', 'Rosario', 'Mendoza', 'La Plata', 'Tucumán', 'Mar del Plata', 'Salta', 'Santa Fe', 'San Juan'],
  },
  {
    code: 'CO', name: 'Colombia',
    cities: ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Cartagena', 'Cúcuta', 'Bucaramanga', 'Pereira', 'Santa Marta', 'Ibagué'],
  },
  {
    code: 'AE', name: 'UAE',
    cities: ['Dubai', 'Abu Dhabi', 'Sharjah', 'Al Ain', 'Ajman', 'Ras Al Khaimah', 'Fujairah', 'Umm Al Quwain'],
  },
  {
    code: 'SA', name: 'Saudi Arabia',
    cities: ['Riyadh', 'Jeddah', 'Mecca', 'Medina', 'Dammam', 'Khobar', 'Taif', 'Tabuk', 'Abha', 'Yanbu'],
  },
  {
    code: 'ZA', name: 'South Africa',
    cities: ['Johannesburg', 'Cape Town', 'Durban', 'Pretoria', 'Port Elizabeth', 'Bloemfontein', 'East London', 'Pietermaritzburg', 'Kimberley', 'Nelspruit'],
  },
  {
    code: 'NG', name: 'Nigeria',
    cities: ['Lagos', 'Abuja', 'Kano', 'Ibadan', 'Port Harcourt', 'Benin City', 'Enugu', 'Kaduna', 'Warri', 'Jos'],
  },
  {
    code: 'AM', name: 'Armenia',
    cities: ['Yerevan', 'Gyumri', 'Vanadzor', 'Hrazdan', 'Abovyan', 'Kapan', 'Armavir', 'Gavar', 'Artashat', 'Dilijan'],
  },
];

/** Full country registry; the small city lists are suggestions, not coverage limits. */
export const ALL_COUNTRIES: Country[] = registry.countries
  .map(({ code, name }) => ({
    code,
    name,
    cities: COUNTRIES.find((country) => country.code === code)?.cities ?? [],
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

export function getCountry(code: string): Country | undefined {
  return COUNTRIES.find((c) => c.code === code);
}
