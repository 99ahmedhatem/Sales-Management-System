// Lead list filter options shared by the admin leads page and the manager page.

export const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'New', label: 'New' },
  { value: 'Assigned', label: 'Assigned' },
  { value: 'Contacted', label: 'Contacted' },
  { value: 'Interested', label: 'Interested' },
  { value: 'Not Interested', label: 'Not Interested' },
  { value: 'Call Back Later', label: 'Call Back Later' },
  { value: 'Converted', label: 'Converted' },
  { value: 'No Answer', label: 'No Answer' },
];

export const PHONE_FILTER_OPTIONS = [
  { value: '', label: 'All Phones' },
  { value: 'has', label: 'Has phone' },
  { value: 'missing', label: 'No phone' },
];

// 071: the email found on the client's website. "business" = a company address, not gmail and the like.
export const EMAIL_FILTER_OPTIONS = [
  { value: '', label: 'All emails' },
  { value: 'has', label: 'Has an email' },
  { value: 'business', label: 'Business email only' },
  { value: 'missing', label: 'No email' },
];

// 071: companies (B2B) or shops (B2C)
export const SEGMENT_FILTER_OPTIONS = [
  { value: '', label: 'All clients' },
  { value: 'b2b', label: 'Companies (B2B)' },
  { value: 'b2c', label: 'Shops (B2C)' },
];
