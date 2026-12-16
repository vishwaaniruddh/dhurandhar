import React from 'react';
import { Redirect } from 'expo-router';

export default function LegacyUsersRedirectScreen() {
  return <Redirect href="/(app)/hrms/employees" />;
}
