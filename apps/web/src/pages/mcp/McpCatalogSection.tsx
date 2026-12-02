import { useMemo } from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import type {
  McpCatalogResponse,
  McpExamplePrompt,
  McpToolDescriptor,
} from '@ledgerworks/domain';

export interface McpCatalogSectionProps {
  catalog: McpCatalogResponse;
  onCopy: (text: string, label: string) => void;
}

export function McpCatalogSection({ catalog, onCopy }: McpCatalogSectionProps) {
  const promptGroups = useMemo(() => {
    const map = new Map<string, McpExamplePrompt[]>();
    for (const item of catalog.examplePrompts) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return [...map.entries()];
  }, [catalog.examplePrompts]);

  const toolGroups = useMemo(() => {
    const map = new Map<string, McpToolDescriptor[]>();
    for (const tool of catalog.tools) {
      const list = map.get(tool.category) ?? [];
      list.push(tool);
      map.set(tool.category, list);
    }
    return [...map.entries()];
  }, [catalog.tools]);

  return (
    <Stack spacing={3}>
      <Paper variant="outlined" sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Box>
            <Typography variant="h6" component="h2">
              What you can ask your AI agent
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Once connected, your AI agent can answer live questions about accounts, project costs,
              bills, invoices, taxes, and SAAMS Accountings rules. Copy any sample question below.
            </Typography>
          </Box>

          <Stack spacing={2}>
            {promptGroups.map(([category, prompts]) => (
              <Box key={category}>
                <Typography variant="subtitle2" color="primary" sx={{ mb: 1 }}>
                  {category}
                </Typography>
                <Stack spacing={1}>
                  {prompts.map((prompt) => (
                    <Paper
                      key={prompt.question}
                      variant="outlined"
                      sx={{
                        p: 1.5,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 2,
                      }}
                    >
                      <Typography variant="body2">{prompt.question}</Typography>
                      <Button
                        size="small"
                        startIcon={<ContentCopyIcon />}
                        onClick={() => onCopy(prompt.question, 'Sample question')}
                        sx={{ flexShrink: 0 }}
                      >
                        Copy
                      </Button>
                    </Paper>
                  ))}
                </Stack>
              </Box>
            ))}
          </Stack>
        </Stack>
      </Paper>

      <Accordion variant="outlined">
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <Typography variant="h6" component="h2">
              Available read-only MCP tools
            </Typography>
            <Chip size="small" label={`${catalog.tools.length} tools`} />
          </Stack>
        </AccordionSummary>
        <AccordionDetails>
          <Stack spacing={2.5}>
            {toolGroups.map(([category, tools]) => (
              <Box key={category}>
                <Typography variant="subtitle2" color="primary" sx={{ mb: 1 }}>
                  {category}
                </Typography>
                <Stack spacing={1}>
                  {tools.map((tool) => (
                    <Paper key={tool.name} variant="outlined" sx={{ p: 1.5 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
                        <Typography variant="subtitle2">{tool.title}</Typography>
                        <Chip
                          size="small"
                          label={tool.name}
                          variant="outlined"
                          sx={{ fontFamily: 'monospace' }}
                        />
                      </Stack>
                      <Typography variant="body2" color="text.secondary">
                        {tool.description}
                      </Typography>
                    </Paper>
                  ))}
                </Stack>
              </Box>
            ))}
          </Stack>
        </AccordionDetails>
      </Accordion>
    </Stack>
  );
}
