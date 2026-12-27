import { sensitivity } from './core/analysis.js';

self.onmessage = ({data}) => {
  const {shift,plan,driver,strategy}=data;
  self.postMessage(sensitivity(shift,plan,driver,{strategy}));
};
