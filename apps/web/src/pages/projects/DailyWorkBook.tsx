import { useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  dailyWorkTotals,
  formatPaise,
  todayInIndia,
  type ProjectDetail,
} from '@ledgerworks/domain';

type WorkBookTab = 'labour' | 'materials' | 'equipment';

/** Cost drill-downs link to `#materials-heading` etc.; open the matching tab. */
const TAB_FOR_HASH: Record<string, WorkBookTab> = {
  '#attendance-heading': 'labour',
  '#materials-heading': 'materials',
  '#equipment-heading': 'equipment',
};

function Stat({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" component="p">
        {label}
      </Typography>
      <Typography
        variant={strong ? 'h6' : 'body1'}
        sx={{ fontWeight: strong ? 700 : 500 }}
        aria-label={`Day ${label.toLowerCase()}`}
      >
        {formatPaise(value)}
      </Typography>
    </Box>
  );
}

/**
 * One place to record a site day: Labour, Materials and Equipment tabs, with the day's total
 * work done (wages incl. OT + materials received + equipment hired) at the top.
 */
export function DailyWorkBook({
  project,
  labour,
  materials,
  equipment,
}: {
  project: ProjectDetail;
  labour: ReactNode;
  materials: ReactNode;
  equipment: ReactNode;
}) {
  const { hash } = useLocation();
  const [tab, setTab] = useState<WorkBookTab>(TAB_FOR_HASH[hash] ?? 'labour');
  const [seenHash, setSeenHash] = useState(hash);
  if (hash !== seenHash) {
    setSeenHash(hash);
    if (TAB_FOR_HASH[hash]) setTab(TAB_FOR_HASH[hash]);
  }
  const [date, setDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [siteId, setSiteId] = useState('');
  const iso = date && date.isValid() ? date.format('YYYY-MM-DD') : todayInIndia();
  const totals = dailyWorkTotals(project, iso, siteId || undefined);
  const sites = project.sites;

  return (
    <Stack spacing={2}>
      <Paper
        variant="outlined"
        component="section"
        aria-label="Daily work book"
        sx={{ p: { xs: 2, sm: 3 } }}
      >
        <Stack spacing={2}>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { md: 'center' } }}
          >
            <Typography variant="h6" component="h2">
              Daily work book
            </Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <DatePicker
                label="Day"
                value={date}
                onChange={(next) => setDate(next)}
                format="DD/MM/YYYY"
                slotProps={{ textField: { size: 'small' } }}
              />
              {sites.length >= 2 && (
                <TextField
                  select
                  size="small"
                  label="Site"
                  value={siteId}
                  onChange={(event) => setSiteId(event.target.value)}
                  sx={{ minWidth: 180 }}
                >
                  <MenuItem value="">All sites</MenuItem>
                  {sites.map((site) => (
                    <MenuItem key={site.id} value={site.id}>
                      {`${site.code} · ${site.name}`}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            </Stack>
          </Stack>
          <Stack
            direction="row"
            spacing={4}
            useFlexGap
            sx={{ flexWrap: 'wrap', alignItems: 'flex-end' }}
          >
            <Stat label="Labour" value={totals.labourPaise} />
            <Stat label="Materials" value={totals.materialPaise} />
            <Stat label="Equipment" value={totals.equipmentPaise} />
            <Stat label="Total" value={totals.totalPaise} strong />
          </Stack>
          <Tabs
            value={tab}
            onChange={(_e, next: WorkBookTab) => setTab(next)}
            aria-label="Daily work book sections"
            variant="scrollable"
            allowScrollButtonsMobile
          >
            <Tab value="labour" label="Labour" />
            <Tab value="materials" label="Materials" />
            <Tab value="equipment" label="Equipment" />
          </Tabs>
        </Stack>
      </Paper>
      <Box role="tabpanel">
        {tab === 'labour' ? labour : tab === 'materials' ? materials : equipment}
      </Box>
    </Stack>
  );
}
