import type React from 'react';
import {
  Badge,
  Block,
  Cluster,
  CollapsibleSection,
  ConfidencePip,
  Datum,
  Grid,
  Heading,
  Quantity,
  Stack,
} from '../components/interface';
import {
  LEGEND_CARTOGRAPHIC_CONFIDENCE_TIERS,
  LEGEND_CARTOGRAPHIC_SHADING_ENTRIES,
} from '../content/guide';
import styles from './LegendGuideView.module.css';

export const LegendCartographySection: React.FC = () => (
  <CollapsibleSection
    title="Galactic Cartography & Confidence Cadence"
    headingAs="h2"
    headingId="legend-cartography-heading"
    data-testid="legend-cartography-section"
  >
    <Stack gap="loose">
      <Grid as="ul" minWidth="md" gap="default">
        {LEGEND_CARTOGRAPHIC_SHADING_ENTRIES.map((entry) => (
          <Block
            as="li"
            padding="loose"
            key={entry.id}
            data-testid="legend-cartography-item"
            data-carto-pattern={entry.id}
          >
            <Stack gap="tight">
              <span
                className={styles.cartographySwatch}
                data-carto-pattern={entry.id}
                aria-hidden="true"
              />
              <Cluster gap="tight" align="center" justify="between">
                <span className={styles.symbolTitle}>{entry.title}</span>
                <Badge status="neutral">{entry.patternLabel}</Badge>
              </Cluster>
              <span className={styles.roleMeta}>{entry.roleLabel}</span>
              <p className={styles.descriptionText}>{entry.description}</p>
            </Stack>
          </Block>
        ))}
      </Grid>

      <Block padding="loose">
        <Stack gap="tight">
          <Heading as="h3">A-Channel Confidence Cadence</Heading>
          <Grid as="ul" minWidth="sm" gap="tight">
            {LEGEND_CARTOGRAPHIC_CONFIDENCE_TIERS.map((tier) => (
              <Block
                as="li"
                padding="default"
                key={tier.id}
                data-testid="legend-cartography-confidence-tier"
                data-confidence={tier.id}
              >
                <Stack gap="tight">
                  <Cluster gap="tight" align="center" justify="between">
                    <Cluster gap="tight" align="center">
                      <ConfidencePip confidence={tier.id} />
                      <span className={styles.symbolTitle}>{tier.label}</span>
                    </Cluster>
                    <Badge confidence={tier.id}>{tier.cadenceLabel}</Badge>
                  </Cluster>
                  <span className={styles.swatchStage} aria-hidden="true">
                    <span
                      className={styles.cadenceTrack}
                      data-confidence={tier.id}
                      aria-hidden="true"
                    />
                  </span>
                  <Datum label="A-channel" value={<Quantity value={tier.alphaCode} />} />
                  <p className={styles.descriptionText}>{tier.description}</p>
                </Stack>
              </Block>
            ))}
          </Grid>
        </Stack>
      </Block>
    </Stack>
  </CollapsibleSection>
);
