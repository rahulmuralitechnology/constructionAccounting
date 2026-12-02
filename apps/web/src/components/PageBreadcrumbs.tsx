import { Link as RouterLink } from 'react-router';
import Breadcrumbs from '@mui/material/Breadcrumbs';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import NavigateNextIcon from '@mui/icons-material/NavigateNext';

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

/** Accessible plain-English breadcrumb trail across detail and entry screens. */
export function PageBreadcrumbs({ items }: { items: readonly BreadcrumbItem[] }) {
  return (
    <Breadcrumbs
      aria-label="Breadcrumb"
      separator={<NavigateNextIcon fontSize="small" />}
      sx={{ mb: 1 }}
    >
      {items.map((item, index) => {
        const isLast = index === items.length - 1;
        if (!item.to || isLast) {
          return (
            <Typography
              key={`${item.label}-${index}`}
              variant="body2"
              color={isLast ? 'text.primary' : 'text.secondary'}
              aria-current={isLast ? 'page' : undefined}
            >
              {item.label}
            </Typography>
          );
        }
        return (
          <Link
            key={`${item.label}-${index}`}
            component={RouterLink}
            to={item.to}
            underline="hover"
            color="text.secondary"
            variant="body2"
          >
            {item.label}
          </Link>
        );
      })}
    </Breadcrumbs>
  );
}
