import type { SimulationNodeDatum, SimulationLinkDatum } from 'd3-force';

export interface GraphNodeDatum extends SimulationNodeDatum {
  id: string;
  label: string;
  note_id: string;
  note_title: string;
  heading_level: number;
  project_id: string;
  project_name: string;
  color: string;
  last_modified: string;
  radius: number;
}

export interface GraphEdgeDatum extends SimulationLinkDatum<GraphNodeDatum> {
  source: string | GraphNodeDatum;
  target: string | GraphNodeDatum;
  edge_type: 'point' | 'embed' | 'reference' | 'heading_child' | string;
}

export interface GraphData {
  nodes: GraphNodeDatum[];
  edges: GraphEdgeDatum[];
}
