import { fireEvent, render } from '@testing-library/react-native';
import { AdminWorkspace, ADMIN_SECTIONS } from '@/components/admin-workspace';
import { adminSectionPath, isAdminSection } from '@/lib/admin-routes';
import fs from 'node:fs';
import path from 'node:path';
import { Platform } from 'react-native';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
it('provides one navigation surface for all platform tools and sends explicit section selections', async () => {
  const select = jest.fn();
  const view = await render(
    <AdminWorkspace section="overview" onSelect={select}>
      {null}
    </AdminWorkspace>,
  );
  await fireEvent.press(view.getByLabelText('adminWorkspace.switchSection'));
  for (const section of ADMIN_SECTIONS)
    expect(view.getAllByText(`adminWorkspace.sections.${section}`).length).toBeGreaterThan(0);
  await fireEvent.press(view.getByText('adminWorkspace.sections.editorial'));
  expect(select).toHaveBeenCalledWith('editorial');
  await fireEvent.press(view.getByLabelText('adminWorkspace.switchSection'));
  await fireEvent.press(view.getByText('adminWorkspace.sections.languages'));
  expect(select).toHaveBeenCalledWith('languages');
});
it('uses direct section paths and removes obsolete redirect routes', () => {
  expect(adminSectionPath('overview')).toBe('/admin');
  for (const section of ADMIN_SECTIONS.filter((s) => s !== 'overview')) {
    expect(adminSectionPath(section)).toBe('/admin/' + section);
    expect(isAdminSection(section)).toBe(true);
  }
  expect(isAdminSection('seo')).toBe(false);
  expect(isAdminSection('discoverability')).toBe(false);
  const routes = path.resolve(__dirname, '../app/[locale]/(app)/admin');
  expect(fs.existsSync(path.join(routes, 'seo.tsx'))).toBe(false);
  expect(fs.existsSync(path.join(routes, 'discoverability.tsx'))).toBe(false);
  expect(
    fs.readFileSync(path.resolve(__dirname, '../components/platform-admin-page.tsx'), 'utf8'),
  ).not.toContain('setParams');
});

it('exposes section URLs and leaves Ctrl-click to the browser without selecting a section', async () => {
  const originalOS = Platform.OS;
  Platform.OS = 'web';
  try {
    const select = jest.fn();
    const ui = await render(<AdminWorkspace section="overview" onSelect={select}
      sectionHref={section => `/es${adminSectionPath(section)}`}>{null}</AdminWorkspace>);
    await fireEvent.press(ui.getByLabelText('adminWorkspace.switchSection'));
    const link = ui.getByRole('link', { name: 'adminWorkspace.sections.editorial' });
    expect(link.props.href).toBe('/es/admin/editorial');
    const event = { ctrlKey: true, preventDefault: jest.fn() };
    await fireEvent.press(link, event);
    expect(select).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  } finally { Platform.OS = originalOS; }
});
