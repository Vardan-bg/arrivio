import { render } from '@testing-library/react-native';

import { COVER_GLYPH_SIZE, EntityCover } from '@/components/entity-cover';

describe('EntityCover', () => {
  it('renders the uploaded photo when the entity has a cover', async () => {
    const ui = await render(<EntityCover uri="https://cdn/cover.jpg" category="food" size="md" />);
    expect(ui.getByTestId('entity-cover-image').props.source).toEqual([
      { uri: 'https://cdn/cover.jpg' },
    ]);
    expect(ui.queryByTestId('entity-cover-placeholder')).toBeNull();
  });

  it('generates an SVG placeholder tinted with the category colour', async () => {
    const ui = await render(<EntityCover uri={null} category="food" size="md" />);
    const placeholder = ui.getByTestId('entity-cover-placeholder');
    expect(placeholder).toBeTruthy();
    expect(ui.queryByTestId('entity-cover-image')).toBeNull();
    expect(ui.getByTestId('entity-cover-placeholder').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ backgroundColor: '#FF5722' })]),
    );
  });

  it('falls back to the neutral category for a missing or unknown category', async () => {
    for (const category of [null, 'nope']) {
      const ui = await render(<EntityCover uri={null} category={category} size="sm" />);
      expect(ui.getByTestId('entity-cover-placeholder').props.style).toEqual(
        expect.arrayContaining([expect.objectContaining({ backgroundColor: '#9E9E9E' })]),
      );
    }
  });

  it('keeps thumbnail art smaller than hero art', () => {
    expect(COVER_GLYPH_SIZE.xs).toBeLessThan(COVER_GLYPH_SIZE.sm);
    expect(COVER_GLYPH_SIZE.sm).toBeLessThan(COVER_GLYPH_SIZE.md);
    expect(COVER_GLYPH_SIZE.md).toBeLessThan(COVER_GLYPH_SIZE.lg);
  });
});

it('passes requested image fit and percentage anchoring to the image renderer', async () => {
  const view = await render(
    <EntityCover
      uri="https://cdn/cover.jpg"
      contentFit="contain"
      contentPosition={{ left: '25%', top: '100%' }}
    />,
  );
  expect(view.getByTestId('entity-cover-image').props).toMatchObject({
    contentFit: 'contain',
    contentPosition: { left: '25%', top: '100%' },
  });
});
