import React from 'react';
import { ResourceListScreen } from '../../../src/components/ResourceListScreen';
import { useI18n } from '../../../src/i18n/I18nContext';

export default function MeetingsScreen() {
  const { t: _t } = useI18n();
  return (
    <ResourceListScreen
      endpoint="/meetings"
      titleKey="title"
      subtitleKey="agenda"
      metaKey="scheduled_at"
      statusKey="status"
      emptyText={_t("No meetings scheduled.")}
      searchPlaceholder="Search meetings..."
      createTitle="Schedule New Meeting"
      createFields={[
        { key: 'title', label: 'Meeting Title', placeholder: 'Weekly Sync', required: true },
        { key: 'agenda', label: 'Agenda / Notes', placeholder: 'Discuss Q4 targets' },
        { key: 'scheduled_at', label: 'Date & Time', type: 'datetime', required: true },
      ]}
    />
  );
}
